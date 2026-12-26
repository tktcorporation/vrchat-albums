import { Cause, Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../lib/errorMapping';
import { logger } from '../../lib/logger';
import type { InitProgressRun } from '../initProgress/emitter';
import { FILTER_PATTERNS } from '../vrchatLog/constants/logPatterns';
import { VRChatLogFileError } from '../vrchatLog/error';
import type { VRChatLogLine } from '../vrchatLog/model';
import * as vrchatLogService from '../vrchatLog/service';
import type { VRChatLogFilePath } from '../vrchatLogFileDir/model';
import * as vrchatLogFileDirService from '../vrchatLogFileDir/service';
import * as worldJoinLogService from '../vrchatWorldJoinLog/service';
import type { LogSyncLock } from './lock';

/** VRChat のログのうち、どの行から後を読むか */
export type RawLogRange =
  | 'all'
  /** DB にある最新のワールド参加と同じ秒か、それより後。DB に無ければすべて */
  | 'sinceLatestWorldJoin';

/** VRChat のログのファイルを探す。無ければ失敗する */
const findRawLogFiles = (): Effect.Effect<
  VRChatLogFilePath[],
  VRChatLogFileError
> =>
  Effect.gen(function* () {
    const { path: dirPath } = yield* vrchatLogFileDirService
      .getValidVRChatLogFileDir()
      .pipe(
        Effect.mapError(
          ({ error }) =>
            new VRChatLogFileError(
              match(error)
                .with('logFilesNotFound', () => 'LOG_FILES_NOT_FOUND' as const)
                .with(
                  'logFileDirNotFound',
                  () => 'LOG_FILE_DIR_NOT_FOUND' as const,
                )
                .exhaustive(),
            ),
        ),
      );
    return yield* vrchatLogFileDirService
      .getVRChatLogFilePathList(dirPath)
      .pipe(
        Effect.mapError(() => new VRChatLogFileError('LOG_FILE_DIR_NOT_FOUND')),
      );
  });

/** 読み始める日時を返す。`all` では、日時の無い行も落とさないよう null */
const findReadStart = (range: RawLogRange): Effect.Effect<Date | null> =>
  match(range)
    .with('all', () => Effect.succeed(null))
    .with('sinceLatestWorldJoin', () =>
      worldJoinLogService.findLatestWorldJoinLog().pipe(
        Effect.map((latest) => latest?.joinDateTime ?? new Date(0)),
        // すべて読んでも、保存済みの行は足さず、登録済みの出来事は登録しないので、時間がかかるだけで済む
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            logger.info(
              `Failed to read the latest world join, reading all logs: ${String(cause)}`,
            );
            return new Date(0);
          }),
        ),
      ),
    )
    .exhaustive();

/**
 * ログ同期の 1 段階目。VRChat のログから、アプリが使う行だけを抜き出して、まだ保存していない行を logStore に足す。
 *
 * VRChat は古いログを自分で消すので、DB に登録する前に保存する。
 *
 * @param progress ファイルごとの進捗（log_append）を送る実行。実行に属さない呼び出しでは省く
 * @returns 範囲に入る、VRChat のログから読んだ行。前から保存していた行も含む
 */
export const appendRawLogs = (
  lock: LogSyncLock,
  range: RawLogRange,
  progress?: InitProgressRun,
): Effect.Effect<VRChatLogLine[], VRChatLogFileError> =>
  Effect.gen(function* () {
    const logFilePathList = yield* findRawLogFiles();
    const readStart = yield* findReadStart(range);
    logger.info(
      `Reading ${logFilePathList.length} VRChat log files from ${readStart?.toISOString() ?? 'the beginning'}`,
    );
    const reportFilesRead = (current: number, total: number) => {
      progress?.stage('log_append', total > 0 ? (current / total) * 100 : 100, {
        current,
        total,
        unit: 'files',
      });
    };
    reportFilesRead(0, logFilePathList.length);

    const rawLogLines = yield* Effect.promise(async () => {
      const linesInRange: VRChatLogLine[] = [];
      // 保存済みの行を月ごとに 1 回だけ読むよう、1 回の同期で使い回す
      const dedupCache = vrchatLogService.createDedupCache();
      for await (const batch of vrchatLogService.streamRawLogLines({
        logFilePathList,
        includesList: FILTER_PATTERNS,
        skipUnterminatedLastLine: true,
        onFilesRead: reportFilesRead,
      })) {
        const logLines =
          readStart === null
            ? batch
            : vrchatLogService.filterLogLinesByDate(batch, readStart);
        linesInRange.push(...logLines);
        await Effect.runPromise(
          vrchatLogService
            .appendUnstoredLines(lock, { logLines, dedupCache })
            .pipe(
              Effect.catchCause((cause) =>
                Effect.fail(
                  new VRChatLogFileError({
                    code: 'LOG_STORE_WRITE_FAILED',
                    message: toError(Cause.squash(cause)).message,
                  }),
                ),
              ),
            ),
        );
      }
      return linesInRange;
    });
    logger.info(`Read ${rawLogLines.length} VRChat log lines`);
    return rawLogLines;
  }).pipe(
    // 書き込みの失敗など。起動処理と画面が失敗として扱えるよう、型付きのエラーにする
    Effect.catchDefect((defect) =>
      Effect.fail(
        defect instanceof VRChatLogFileError
          ? defect
          : new VRChatLogFileError({
              code: 'UNKNOWN',
              message: toError(defect).message,
            }),
      ),
    ),
    Effect.tapError((error) =>
      Effect.sync(() => {
        logger.error({
          message: 'Failed to append log lines',
          details: { error: error.message },
        });
      }),
    ),
  );
