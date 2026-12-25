/**
 * バックアップ・ロールバックサービスの Data.TaggedError 定義
 *
 * @see docs/superpowers/specs/2026-03-22-effect-native-error-handling-design.md
 */

import { Data } from 'effect';

import type { LogStoreAccessFailed } from '../fileHandlers/logStorageManager';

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

/** 元に戻せない取り込みが指定された */
export class RollbackNotUndoable extends Data.TaggedError(
  'RollbackNotUndoable',
)<{
  backupId: string;
}> {}

/** 取り除いた後で、VRChat のログを読み直せなかった */
export class RollbackReloadFailed extends Data.TaggedError(
  'RollbackReloadFailed',
)<{
  message: string;
}> {}

/** 元に戻し終えたが、履歴に記録できなかった */
export class RollbackStatusNotSaved extends Data.TaggedError(
  'RollbackStatusNotSaved',
)<{
  message: string;
}> {}

/** ロールバックエラーの Union 型 */
export type RollbackServiceError =
  | BackupServiceError
  | LogStoreAccessFailed
  | RollbackNotUndoable
  | RollbackReloadFailed
  | RollbackStatusNotSaved;
