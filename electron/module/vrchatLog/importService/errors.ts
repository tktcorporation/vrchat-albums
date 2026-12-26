/**
 * インポートサービスの Data.TaggedError 定義
 *
 * @see docs/superpowers/specs/2026-03-22-effect-native-error-handling-design.md
 */

import { Data } from 'effect';

/** インポート対象ファイルが見つからない */
export class ImportNoFilesFound extends Data.TaggedError('ImportNoFilesFound')<{
  paths: string[];
}> {}

/** 取り込みで何が増えるかを、調べるか保存できなかった。何も取り込んでいない */
export class ImportPreparationFailed extends Data.TaggedError(
  'ImportPreparationFailed',
)<{
  message: string;
}> {}

/** インポート対象の存在確認か読み込みに失敗（権限不足・I/O エラーなど） */
export class ImportFileAccessFailed extends Data.TaggedError(
  'ImportFileAccessFailed',
)<{
  path: string;
  message: string;
  cause: unknown;
}> {}

/** 取り込む前に、VRChat のログを読めなかった。何も取り込んでいない */
export class ImportSyncFailed extends Data.TaggedError('ImportSyncFailed')<{
  message: string;
}> {}

/** logStore か DB に足す途中で失敗した。足した分は元に戻せる */
export class ImportInterrupted extends Data.TaggedError('ImportInterrupted')<{
  message: string;
  cause: unknown;
}> {}

/** インポートエラーの Union 型 */
export type ImportServiceError =
  | ImportNoFilesFound
  | ImportPreparationFailed
  | ImportFileAccessFailed
  | ImportSyncFailed
  | ImportInterrupted;
