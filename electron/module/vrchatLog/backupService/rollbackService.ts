import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { logger } from '../../../lib/logger';
import { deleteLogRecords } from '../../logInfo/logRecords';
import {
  isRawLogMissing,
  reloadRawLogsHoldingLock,
  withLogSyncLock,
} from '../../logSync/service';
import { removeLogLines } from '../fileHandlers/logStorageManager';
import {
  backupService,
  getBackupErrorMessage,
  type ImportBackupMetadata,
} from './backupService';
import {
  RollbackNotUndoable,
  RollbackReloadFailed,
  type RollbackServiceError,
  RollbackStatusNotSaved,
} from './errors';

/**
 * RollbackServiceError からユーザー向けメッセージを取得
 */
export const getRollbackErrorMessage = (error: RollbackServiceError): string =>
  match(error)
    .with(
      { _tag: 'RollbackNotUndoable' },
      () =>
        'この取り込みは元に戻せません。元に戻せるのは、まだ戻していない、いちばん新しい取り込みだけです',
    )
    .with(
      { _tag: 'LogStoreAccessFailed' },
      (e) =>
        `ログを書き換えられませんでした。もう一度「元に戻す」を押すと続きから戻します: ${e.message}`,
    )
    .with(
      { _tag: 'RollbackReloadFailed' },
      (e) =>
        `VRChatのログを読み直せませんでした。もう一度「元に戻す」を押すと続きから戻します: ${e.message}`,
    )
    .with(
      { _tag: 'RollbackStatusNotSaved' },
      (e) =>
        `取り込みは元に戻しましたが、履歴に記録できませんでした。もう一度「元に戻す」を押すと記録し直します: ${e.message}`,
    )
    .otherwise(getBackupErrorMessage);

/**
 * 取り込みを元に戻すサービス
 *
 * @see docs/log-sync-architecture.md - 取り込みと、元に戻す処理
 */
export class RollbackService {
  /**
   * 取り込みで増えた行と記録だけを、logStore と DB から取り除く。取り込みの後に貯まったログは残る。
   *
   * 途中で失敗したり落ちたりしても、取り除く予定の無い行は失わない。履歴は「元に戻す」を押せるまま残り、
   * もう一度実行すると続きから取り除く。
   */
  rollbackToBackup(
    backupId: string,
  ): Effect.Effect<ImportBackupMetadata, RollbackServiceError> {
    return withLogSyncLock((lock) =>
      Effect.gen(function* () {
        // 待っている間に別の取り込みや「元に戻す」が終わることがあるので、排他の中で履歴を読む
        const { undoable, ...backup } =
          yield* backupService.getBackup(backupId);
        if (!undoable) {
          return yield* new RollbackNotUndoable({ backupId });
        }

        const journal = yield* backupService.readJournal(backup);
        yield* removeLogLines(new Map(Object.entries(journal.addedLines)));
        // DBQueueError は Error ではない値なので、defect にする前に Error に変換する
        yield* deleteLogRecords(journal.addedRecords).pipe(
          Effect.catch((error) => Effect.die(toError(error))),
        );
        // 取り込む前の差分同期は、DB の最新の日時より前の行を読まない。ログのフォルダが無いと何も読めない。
        // どちらのときも、取り除いた行が VRChat のログにもあるので、残っているログをすべて読んで足し直す
        yield* reloadRawLogsHoldingLock(lock).pipe(
          Effect.catchIf(isRawLogMissing, () => Effect.void),
          Effect.mapError(
            (error) => new RollbackReloadFailed({ message: error.message }),
          ),
        );
        const rolledBack: ImportBackupMetadata = {
          ...backup,
          status: 'rolled_back',
        };
        yield* backupService.saveMetadata(rolledBack).pipe(
          Effect.mapError(
            (error) =>
              new RollbackStatusNotSaved({
                message: getBackupErrorMessage(error),
              }),
          ),
        );

        logger.info(`Rollback completed successfully: ${backupId}`);
        return rolledBack;
      }),
    );
  }
}

// デフォルトインスタンスをエクスポート
export const rollbackService = new RollbackService();
