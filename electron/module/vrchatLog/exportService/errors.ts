import { Data } from 'effect';

/** 保存済みのログを読めない */
export class ExportLogReadFailed extends Data.TaggedError(
  'ExportLogReadFailed',
)<{
  message: string;
}> {}

/** 書き出し先に書き込めない */
export class ExportFileWriteFailed extends Data.TaggedError(
  'ExportFileWriteFailed',
)<{
  path: string;
  message: string;
}> {}

/** 書き出しの失敗 */
export type ExportServiceError = ExportLogReadFailed | ExportFileWriteFailed;
