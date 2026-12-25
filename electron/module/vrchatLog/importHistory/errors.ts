/**
 * 取り込みの履歴と、取り込みを元に戻す処理の失敗
 *
 * @see docs/superpowers/specs/2026-03-22-effect-native-error-handling-design.md
 */

import { Data } from 'effect';

import type { LogStoreAccessFailed } from '../fileHandlers/logStorageManager';

// --- 取り込みの履歴 ---

/** 履歴か、増えるものの一覧を保存できない */
export class ImportHistoryWriteFailed extends Data.TaggedError(
  'ImportHistoryWriteFailed',
)<{
  path: string;
  message: string;
}> {}

/** 取り込みで増えたものの一覧を読めない */
export class ImportJournalUnreadable extends Data.TaggedError(
  'ImportJournalUnreadable',
)<{
  path: string;
  message: string;
}> {}

/** 履歴を読めない */
export class ImportHistoryReadFailed extends Data.TaggedError(
  'ImportHistoryReadFailed',
)<{
  message: string;
  cause?: unknown;
}> {}

/** 指定された取り込みが履歴に無い */
export class ImportNotFound extends Data.TaggedError('ImportNotFound')<{
  importId: string;
}> {}

export type ImportHistoryError =
  | ImportHistoryWriteFailed
  | ImportJournalUnreadable
  | ImportHistoryReadFailed
  | ImportNotFound;

// --- 元に戻す ---

/** 元に戻せない取り込みが指定された */
export class ImportNotUndoable extends Data.TaggedError('ImportNotUndoable')<{
  importId: string;
}> {}

/** 行は取り除いたが、DB の記録を取り除けなかった */
export class UndoRecordsNotRemoved extends Data.TaggedError(
  'UndoRecordsNotRemoved',
)<{
  message: string;
}> {}

/** 取り除いた後で、VRChat のログを読み直せなかった */
export class UndoReloadFailed extends Data.TaggedError('UndoReloadFailed')<{
  message: string;
}> {}

/** 元に戻し終えたが、履歴に記録できなかった */
export class UndoStatusNotSaved extends Data.TaggedError('UndoStatusNotSaved')<{
  message: string;
}> {}

export type UndoImportError =
  | ImportHistoryError
  | LogStoreAccessFailed
  | ImportNotUndoable
  | UndoRecordsNotRemoved
  | UndoReloadFailed
  | UndoStatusNotSaved;
