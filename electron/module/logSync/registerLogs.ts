import * as datefns from 'date-fns';
import { Data, Effect } from 'effect';

import { getDBQueue } from '../../lib/dbQueue';
import { toError } from '../../lib/errorMapping';
import { logger } from '../../lib/logger';
import type { InitProgressRun } from '../initProgress/emitter';
import {
  insertLogInfos,
  type LogInfo,
  type LogRecordKey,
  toLogRecordKey,
} from '../logInfo/logRecords';
import type { StoredLogRange } from '../vrchatLog/fileHandlers/logStorageManager';
import { monthOfFile } from '../vrchatLog/fileHandlers/logStoreFiles';
import type { VRChatLogLine } from '../vrchatLog/model';
import * as vrchatLogService from '../vrchatLog/service';
import type { VRChatPlayerJoinLogModel } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import * as playerJoinLogService from '../VRChatPlayerJoinLogModel/playerJoinLog.service';
import type { VRChatPlayerLeaveLogModel } from '../VRChatPlayerLeaveLogModel/playerLeaveLog.model';
import * as playerLeaveLogService from '../VRChatPlayerLeaveLogModel/playerLeaveLog.service';
import * as worldJoinLogService from '../vrchatWorldJoinLog/service';
import type { VRChatWorldJoinLogModel } from '../vrchatWorldJoinLog/VRChatWorldJoinLogModel/s_model';
import type { LogSyncLock } from './lock';
import { logStep } from './logStep';

/**
 * log_load ステージの進捗のうち、ログストアファイルの読み込みに割り当てる割合（%）。
 * 残りを DB 書き込みに割り当てる。全件同期では読み込みと書き込みがどちらも件数に比例して時間がかかり、
 * 書き込みの方が重いため、書き込みに多く割り当てる。
 */
const LOG_LOAD_READ_SHARE_PERCENT = 40;

/** 1 回に登録する出来事の数。登録の進捗は、この数ごとに送る */
const INSERT_BATCH_SIZE = 5000;

/** 登録する出来事を、どこから読むか */
export type LogSource =
  /** 保存したログのすべて */
  | { readonly kind: 'allStored' }
  /**
   * DB にある最新の記録から後。
   * `rawLogLines` は、この同期が VRChat のログから読んだ行（前から保存していた行も含む）。あればそれだけを使い、
   * 保存したログは読まない。無ければ、保存したログを最新の記録の月から読む。前の同期が保存の後で止まり、
   * VRChat のログからもその行が消えていると、保存したログにしか残っていないため。
   */
  | {
      readonly kind: 'sinceLatestRecord';
      readonly rawLogLines: VRChatLogLine[];
    };

/** 保存したログのうち、読めなかったファイル */
export interface UnreadableLogFile {
  path: string;
  /** どの月（`YYYY-MM`）のログか。月に分ける前のファイルなら null */
  yearMonth: string | null;
}

/** 新しく登録した記録。登録済みだったものは含まない */
interface CreatedLogs {
  createdWorldJoinLogModelList: VRChatWorldJoinLogModel[];
  createdPlayerJoinLogModelList: VRChatPlayerJoinLogModel[];
  createdPlayerLeaveLogModelList: VRChatPlayerLeaveLogModel[];
}

export interface RegisteredLogs extends CreatedLogs {
  /** 読めなかったので、登録していないファイル。画面で知らせる */
  unreadableLogFiles: UnreadableLogFile[];
}

/** 保存したログを読む範囲を決めるための、DB の最新の記録を読めなかった */
export class LatestRecordsReadFailed extends Data.TaggedError(
  'LatestRecordsReadFailed',
)<{ message: string }> {}

/** 種類ごとの、DB にある最新の記録の日時。記録が無い種類は undefined */
type LatestRecordDates = Record<LogRecordKey['type'], Date | undefined>;

const findLatestRecordDates = (): Effect.Effect<LatestRecordDates, Error> =>
  Effect.tryPromise({
    try: async () => {
      const [worldJoin, playerJoin, playerLeave] = await Promise.all([
        // DBHelperError は Error ではない値なので、reject されたときにメッセージとスタックが残るよう Error に変換する
        Effect.runPromise(
          worldJoinLogService
            .findLatestWorldJoinLog()
            .pipe(Effect.mapError(toError)),
        ),
        Effect.runPromise(playerJoinLogService.findLatestPlayerJoinLog()),
        playerLeaveLogService.findLatestPlayerLeaveLog(),
      ]);
      return {
        worldJoin: worldJoin?.joinDateTime,
        playerJoin: playerJoin?.joinDateTime,
        playerLeave: playerLeave?.leaveDateTime,
      };
    },
    catch: toError,
  });

/** 保存したログを読み始める日時。DB にある最新の記録の日時で、DB が空なら 1 年前 */
const toReadStart = (latest: LatestRecordDates): Date =>
  Object.values(latest)
    .filter((date) => date !== undefined)
    .toSorted(datefns.compareAsc)
    .at(-1) ?? datefns.subYears(new Date(), 1);

/**
 * 同じ種類の最新の記録と、同じ秒か、それより後の出来事だけを残す。
 *
 * 同じ秒の出来事も残すのは、ログの日時が秒までのため。同じ秒に何人も入る途中で前の同期が走ると、残りの人は
 * DB の最新と同じ日時になる。登録済みの出来事は、一意インデックスに当たって挿入されない。
 */
const dropOlderThanLatest = (
  logInfos: readonly LogInfo[],
  latest: LatestRecordDates,
): LogInfo[] =>
  logInfos.filter((logInfo) => {
    const { type, at } = toLogRecordKey(logInfo);
    const latestAt = latest[type];
    return latestAt === undefined || at >= latestAt;
  });

/** 登録する出来事と、それを読み終えた時点の log_load の進捗（%） */
interface LogInfosToRegister {
  logInfos: LogInfo[];
  unreadableLogFiles: UnreadableLogFile[];
  progressPercent: number;
}

/**
 * 保存したログから出来事を読む。
 *
 * 読めないファイルは飛ばす。1 つも読めなくても失敗にしないのは、写真の登録まで進めて、ほかのものは見られるようにするため。
 */
const readStoredLogInfos = (
  range: StoredLogRange,
  progress: InitProgressRun,
): Effect.Effect<LogInfosToRegister> =>
  Effect.gen(function* () {
    const { logInfos, unreadable, totalFiles } = yield* logStep(
      `stored log read from ${range === 'all' ? 'the beginning' : range.fromMonthOf.toISOString()}`,
      vrchatLogService.loadStoredLogInfos({
        range,
        onFilesRead: (filesRead, totalFiles) => {
          progress.stage(
            'log_load',
            totalFiles > 0
              ? (filesRead / totalFiles) * LOG_LOAD_READ_SHARE_PERCENT
              : LOG_LOAD_READ_SHARE_PERCENT,
            { current: filesRead, total: totalFiles, unit: 'files' },
          );
        },
      }),
    );

    if (unreadable.length > 0) {
      logger.warnWithSentry({
        message: `Failed to process ${unreadable.length} log files out of ${totalFiles}`,
        details: {
          unreadable: unreadable.map(({ path, cause }) => ({
            path,
            cause: String(cause),
          })),
        },
      });
    }
    return {
      logInfos,
      unreadableLogFiles: unreadable.map(({ path }) => ({
        path,
        yearMonth: monthOfFile(path),
      })),
      progressPercent: LOG_LOAD_READ_SHARE_PERCENT,
    };
  });

const readLogInfos = (
  source: LogSource,
  progress: InitProgressRun,
): Effect.Effect<LogInfosToRegister, LatestRecordsReadFailed> =>
  Effect.gen(function* () {
    if (source.kind === 'allStored') {
      return yield* readStoredLogInfos('all', progress);
    }

    if (source.rawLogLines.length > 0) {
      progress.stage('log_load', 0);
      const { logInfos } = vrchatLogService.parseLogLines(source.rawLogLines);
      // 読む範囲は決まっているので、DB を読めないのは登録もできない失敗として defect にする。
      // 起動処理は、defect なら起動の失敗にし、型付きのエラーなら記録を残して起動を続ける
      const latest = yield* findLatestRecordDates().pipe(Effect.orDie);
      return {
        logInfos: dropOlderThanLatest(logInfos, latest),
        unreadableLogFiles: [],
        progressPercent: 0,
      };
    }

    const latest = yield* findLatestRecordDates().pipe(
      Effect.mapError(
        ({ message }) => new LatestRecordsReadFailed({ message }),
      ),
    );
    const stored = yield* readStoredLogInfos(
      { fromMonthOf: toReadStart(latest) },
      progress,
    );
    return {
      ...stored,
      logInfos: dropOlderThanLatest(stored.logInfos, latest),
    };
  });

/**
 * 出来事を、1 つのトランザクションで DB に登録する。途中で失敗すれば、1 件も登録しない。
 *
 * DB への書き込みは処理本体（utilityProcess）のイベントループを止めるので、進捗はコミットの後でまとめて画面に届く。
 */
const insertAll = (
  lock: LogSyncLock,
  { logInfos, progressPercent }: LogInfosToRegister,
  progress: InitProgressRun,
): Effect.Effect<CreatedLogs> =>
  Effect.gen(function* () {
    const reportInserted = (inserted: number) => {
      progress.stage(
        'log_load',
        logInfos.length > 0
          ? progressPercent +
              (inserted / logInfos.length) * (100 - progressPercent)
          : 100,
        { current: inserted, total: logInfos.length, unit: 'logs' },
      );
    };
    reportInserted(0);

    const registered = yield* (
      getDBQueue()
        .transaction((tx) => {
          const results: CreatedLogs = {
            createdWorldJoinLogModelList: [],
            createdPlayerJoinLogModelList: [],
            createdPlayerLeaveLogModelList: [],
          };
          for (let i = 0; i < logInfos.length; i += INSERT_BATCH_SIZE) {
            const batch = logInfos.slice(i, i + INSERT_BATCH_SIZE);
            const inserted = insertLogInfos(lock, tx, batch);
            results.createdWorldJoinLogModelList.push(...inserted.worldJoins);
            results.createdPlayerJoinLogModelList.push(...inserted.playerJoins);
            results.createdPlayerLeaveLogModelList.push(
              ...inserted.playerLeaves,
            );
            reportInserted(i + batch.length);
          }
          return results;
        }, 'logInfo.batchInsert')
        // DBQueueError は予期しない失敗なので defect にする。Error ではない値なので、先に Error に変換する
        .pipe(Effect.catch((error) => Effect.die(toError(error))))
    );

    // 登録が 0 件でもステージを完了させる（コミットの後なので、ワールド数・人数も更新できる）
    reportInserted(logInfos.length);
    progress.dbUpdated({ logsChanged: true });
    return registered;
  });

/**
 * ログの出来事（ワールド参加・プレイヤーの参加と退出）を DB に登録する。
 * 登録済みの出来事は飛ばすので、同じログから何度登録しても行は増えない。
 */
export const registerLogs = (
  lock: LogSyncLock,
  source: LogSource,
  progress: InitProgressRun,
): Effect.Effect<RegisteredLogs, LatestRecordsReadFailed> =>
  Effect.gen(function* () {
    const toRegister = yield* readLogInfos(source, progress);
    const created = yield* logStep(
      `DB insert of ${toRegister.logInfos.length} logs`,
      insertAll(lock, toRegister, progress),
    );
    return { ...created, unreadableLogFiles: toRegister.unreadableLogFiles };
  });
