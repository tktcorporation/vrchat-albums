import * as path from 'node:path';

import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { logger } from '../../../lib/logger';
import { deleteLogRecords } from '../../logInfo/logRecords';
import { withLogSyncLock } from '../../logSync/service';
import { removeLogLines } from '../fileHandlers/logStorageManager';
import {
  backupService,
  getBackupErrorMessage,
  type ImportBackupMetadata,
} from './backupService';
import {
  type BackupServiceError,
  RollbackBackupAccessFailed,
  RollbackDataNotFound,
  RollbackLogStoreWriteFailed,
  type RollbackServiceError,
} from './errors';
import { deriveJournalFromFullCopy } from './fullCopyBackup';
import type { ImportJournal } from './importJournal';

/**
 * RollbackServiceError からユーザー向けメッセージを取得
 */
export const getRollbackErrorMessage = (error: RollbackServiceError): string =>
  match(error)
    .with(
      { _tag: 'RollbackDataNotFound' },
      (e) => `取り込み前に戻すためのデータがありません: ${e.path}`,
    )
    .with({ _tag: 'RollbackBackupAccessFailed' }, (e) => e.message)
    .with(
      { _tag: 'RollbackLogStoreWriteFailed' },
      (e) => `ログの書き換えに失敗しました: ${e.message}`,
    )
    .exhaustive();

const toBackupAccessFailed = (error: BackupServiceError) =>
  new RollbackBackupAccessFailed({ message: getBackupErrorMessage(error) });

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
    backup: ImportBackupMetadata,
  ): Effect.Effect<void, RollbackServiceError> {
    return withLogSyncLock(() =>
      Effect.gen({ self: this }, function* () {
        logger.info(`Starting rollback to backup: ${backup.id}`);

        const journal = yield* this.loadJournal(backup);
        yield* removeLogLines(new Map(Object.entries(journal.addedLines))).pipe(
          Effect.mapError(
            (error) =>
              new RollbackLogStoreWriteFailed({ message: error.message }),
          ),
        );
        // DBQueueError は Error ではない値なので、defect にする前に Error に変換する
        yield* deleteLogRecords(journal.addedRecords).pipe(
          Effect.catch((error) => Effect.die(toError(error))),
        );
        yield* backupService
          .saveMetadata({ ...backup, status: 'rolled_back' })
          .pipe(Effect.mapError(toBackupAccessFailed));

        logger.info(`Rollback completed successfully: ${backup.id}`);
      }),
    );
  }

  /**
   * 取り除くものの一覧を読む。一覧が無いバックアップでは、写しから求めて保存してから返す。
   * 先に保存するのは、取り除いた行をバックアップのフォルダに残すため。
   */
  private loadJournal(
    backup: ImportBackupMetadata,
  ): Effect.Effect<ImportJournal, RollbackServiceError> {
    return Effect.gen(function* () {
      const saved = yield* backupService
        .readJournal(backup)
        .pipe(Effect.mapError(toBackupAccessFailed));
      if (saved !== null) {
        return saved;
      }

      const backupPath = path.join(
        backupService.getBackupBasePath(),
        backup.exportFolderPath,
      );
      const derived = yield* Effect.promise(() =>
        deriveJournalFromFullCopy({
          backupPath,
          backupTimestamp: backup.backupTimestamp,
        }),
      );
      if (derived === null) {
        return yield* new RollbackDataNotFound({ path: backupPath });
      }
      yield* backupService
        .writeJournal(backup, derived)
        .pipe(Effect.mapError(toBackupAccessFailed));
      return derived;
    });
  }
}

// デフォルトインスタンスをエクスポート
export const rollbackService = new RollbackService();
