import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { logger } from '../../../lib/logger';
import {
  type LogInfo,
  replaceLogRecords,
  toLogRecordKey,
} from '../../logInfo/logRecords';
import { withLogSyncLock } from '../../logSync/lock';
import {
  isRawLogMissing,
  reloadRawLogsHoldingLock,
} from '../../logSync/service';
import {
  type LogStoreAccessFailed,
  readStoredMonthsWithNextOrFail,
  removeLogLines,
} from '../fileHandlers/logStorageManager';
import { castToVRChatLogLine } from '../model';
import { parseLogLines } from '../parsers';
import {
  ImportNotUndoable,
  UndoRecordsNotRemoved,
  UndoReloadFailed,
  type UndoImportError,
  UndoStatusNotSaved,
} from './errors';
import {
  importHistoryService,
  getImportHistoryErrorMessage,
  type ImportMetadata,
} from './importHistoryService';
import type { ImportJournal } from './importJournal';

/** ユーザーに見せる、失敗の説明 */
export const getUndoImportErrorMessage = (error: UndoImportError): string =>
  match(error)
    .with(
      { _tag: 'ImportNotUndoable' },
      () =>
        'この取り込みは元に戻せません。元に戻せるのは、まだ戻していない、いちばん新しい取り込みだけです',
    )
    .with(
      { _tag: 'LogStoreAccessFailed' },
      (e) =>
        `ログを書き換えられませんでした。もう一度「元に戻す」を押すと続きから戻します: ${e.message}`,
    )
    .with(
      { _tag: 'UndoRecordsNotRemoved' },
      (e) =>
        `記録を取り除けませんでした。もう一度「元に戻す」を押すと続きから戻します: ${e.message}`,
    )
    .with(
      { _tag: 'UndoReloadFailed' },
      (e) =>
        `VRChatのログを読み直せませんでした。もう一度「元に戻す」を押すと続きから戻します: ${e.message}`,
    )
    .with(
      { _tag: 'UndoStatusNotSaved' },
      (e) =>
        `取り込みは元に戻しましたが、履歴に記録できませんでした。もう一度「元に戻す」を押すと記録し直します: ${e.message}`,
    )
    .otherwise(getImportHistoryErrorMessage);

/**
 * 取り込みで DB に登録した出来事のうち、足した行を取り除いた後も、残る行から読めるもの。
 *
 * 取り込む前から保存してあった行や、同じ出来事を VRChat のログから保存した行（先頭の書き方が違うので別の行になる）が残る。
 */
const findRemainingRecords = (
  journal: ImportJournal,
): Effect.Effect<LogInfo[], LogStoreAccessFailed> =>
  Effect.gen(function* () {
    const added = new Set<string>(Object.values(journal.addedLines).flat());
    const remainingLines = (yield* readStoredMonthsWithNextOrFail([
      ...Object.keys(journal.addedLines),
      ...journal.addedRecords.map(({ at }) => datefns.format(at, 'yyyy-MM')),
    ])).filter((line) => !added.has(line));
    const addedKeys = new Set(
      journal.addedRecords.map((key) => JSON.stringify(key)),
    );
    return parseLogLines(
      remainingLines.map((line) => castToVRChatLogLine(line)),
    ).logInfos.filter((logInfo) =>
      addedKeys.has(JSON.stringify(toLogRecordKey(logInfo))),
    );
  });

/**
 * 取り込みを元に戻すサービス
 *
 * @see docs/log-sync-architecture.md - 取り込みと、元に戻す処理
 */
export class UndoImportService {
  /**
   * 取り込みで増えた行と記録だけを、logStore と DB から取り除く。取り込みの後に貯まったログは残る。
   *
   * 途中で失敗したり落ちたりしても、取り除く予定の無い行は失わない。履歴は「元に戻す」を押せるまま残り、
   * もう一度実行すると続きから取り除く。
   */
  undoImport(importId: string): Effect.Effect<ImportMetadata, UndoImportError> {
    return withLogSyncLock((lock) =>
      Effect.gen(function* () {
        // 待っている間に別の取り込みや「元に戻す」が終わることがあるので、排他の中で履歴を読む
        const { undoable, ...metadata } =
          yield* importHistoryService.getImport(importId);
        if (!undoable) {
          return yield* new ImportNotUndoable({ importId });
        }

        const journal = yield* importHistoryService.readJournal(metadata);
        const remainingRecords = yield* findRemainingRecords(journal);
        yield* removeLogLines(
          lock,
          new Map(Object.entries(journal.addedLines)),
        );
        yield* replaceLogRecords(
          lock,
          journal.addedRecords,
          remainingRecords,
        ).pipe(
          Effect.orDie,
          Effect.catchDefect((cause) => {
            logger.error({
              message: 'Failed to remove imported records',
              stack: toError(cause),
            });
            return Effect.fail(
              new UndoRecordsNotRemoved({ message: toError(cause).message }),
            );
          }),
        );
        // 取り込むときに VRChat のログのフォルダが無かったか、別のフォルダだったときは、取り除いた行が
        // 今の VRChat のログにもあるので、すべて読んで足し直す
        yield* reloadRawLogsHoldingLock(lock).pipe(
          Effect.catchIf(isRawLogMissing, () => Effect.void),
          Effect.mapError(
            (error) => new UndoReloadFailed({ message: error.message }),
          ),
        );
        const undone: ImportMetadata = {
          ...metadata,
          status: 'rolled_back',
        };
        yield* importHistoryService.saveMetadata(undone).pipe(
          Effect.mapError(
            (error) =>
              new UndoStatusNotSaved({
                message: getImportHistoryErrorMessage(error),
              }),
          ),
        );

        logger.info(`Import undone: ${importId}`);
        return undone;
      }),
    );
  }
}

export const undoImportService = new UndoImportService();
