/**
 * バックアップ・ロールバックサービスの Data.TaggedError 定義
 *
 * @see docs/superpowers/specs/2026-03-22-effect-native-error-handling-design.md
 */

import { Data } from 'effect';

// --- Backup errors ---

/** バックアップのファイルの書き込みに失敗 */
export class BackupWriteFailed extends Data.TaggedError('BackupWriteFailed')<{
  path: string;
  message: string;
}> {}

/** 取り込みで増えたものの一覧を読めない */
export class BackupJournalUnreadable extends Data.TaggedError(
  'BackupJournalUnreadable',
)<{
  path: string;
  message: string;
}> {}

/** バックアップ履歴の読み込みに失敗 */
export class BackupHistoryReadFailed extends Data.TaggedError(
  'BackupHistoryReadFailed',
)<{
  message: string;
  cause?: unknown;
}> {}

/** 指定されたバックアップが見つからない */
export class BackupNotFound extends Data.TaggedError('BackupNotFound')<{
  backupId: string;
}> {}

/** バックアップエラーの Union 型 */
export type BackupServiceError =
  | BackupWriteFailed
  | BackupJournalUnreadable
  | BackupHistoryReadFailed
  | BackupNotFound;

// --- Rollback errors ---

/** 取り除くものを決められるデータがバックアップに無い */
export class RollbackDataNotFound extends Data.TaggedError(
  'RollbackDataNotFound',
)<{
  path: string;
}> {}

/** バックアップを読めない、または書けない */
export class RollbackBackupAccessFailed extends Data.TaggedError(
  'RollbackBackupAccessFailed',
)<{
  message: string;
}> {}

/** logStore を書き換えられない */
export class RollbackLogStoreWriteFailed extends Data.TaggedError(
  'RollbackLogStoreWriteFailed',
)<{
  message: string;
}> {}

/** ロールバックエラーの Union 型 */
export type RollbackServiceError =
  | RollbackDataNotFound
  | RollbackBackupAccessFailed
  | RollbackLogStoreWriteFailed;
