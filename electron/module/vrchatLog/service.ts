import { Effect } from 'effect';

import type { VRChatLogFilePath } from '../vrchatLogFileDir/model';
import {
  DETECTION_BROAD_PATTERNS,
  FILTER_PATTERNS,
} from './constants/logPatterns';
import type { VRChatLogFileError } from './error';
// ファイルハンドラー機能のインポート
import {
  appendLoglinesToFile,
  createDedupCache,
  getLegacyLogStoreFilePath,
  getLogLinesByLogFilePathListStreaming,
  getLogLinesByLogFilePathListWithPartialSuccess,
  getLogStoreFilePathsInRange,
  importLogLinesFromPhotoPaths,
} from './fileHandlers';
import type { VRChatLogStoreFilePath } from './model';
// パーサー機能のインポート
import {
  convertLogLinesToWorldAndPlayerJoinLogInfos,
  filterLogLinesByDate,
  type VRChatPlayerJoinLog,
  type VRChatPlayerLeaveLog,
  type VRChatWorldJoinLog,
} from './parsers';
import { detectAndReportUnknownPatterns } from './parsers/unknownPatternDetector';
import type { PartialSuccessResult } from './types/partialSuccess';

/**
 * VRChatログサービスのメインインターフェース
 * ログファイルの処理と情報抽出を提供
 */

export type LogInfoPartialSuccessResult = PartialSuccessResult<
  (VRChatWorldJoinLog | VRChatPlayerJoinLog | VRChatPlayerLeaveLog)[],
  { path: string; error: VRChatLogFileError }
>;

/**
 * 複数のVRChatログファイルからログ情報を取得（部分的な成功を許容）
 * エラーが発生しても処理を継続し、成功した部分のデータを返す
 * @param logFilePathList ログファイルパスのリスト
 * @returns 部分的な成功結果（成功したログ情報とエラー情報）
 */
export const getVRChaLogInfoByLogFilePathListWithPartialSuccess = (
  logFilePathList: (VRChatLogFilePath | VRChatLogStoreFilePath)[],
  options?: {
    /** ファイルを読み終えるたびに、読み終えたファイル数と総ファイル数を受け取る（進捗表示用） */
    onFilesRead?: (filesRead: number, totalFiles: number) => void;
  },
): Effect.Effect<LogInfoPartialSuccessResult> =>
  Effect.tryPromise({
    try: async (): Promise<LogInfoPartialSuccessResult> => {
      // FILTER_PATTERNS（パース対象）に加え、DETECTION_BROAD_PATTERNS（[Behaviour] 等）も
      // 含めて読み込む。広域フィルタの行は未知パターン検知に使い、パーサーはマッチしない行を読み飛ばす。
      const logLineListResult =
        await getLogLinesByLogFilePathListWithPartialSuccess({
          logFilePathList,
          onFilesRead: options?.onFilesRead,
          includesList: [
            ...new Set([...FILTER_PATTERNS, ...DETECTION_BROAD_PATTERNS]),
          ],
        });

      const parseResult = convertLogLinesToWorldAndPlayerJoinLogInfos(
        logLineListResult.data,
      );

      // 未知の [Behaviour] パターンがあれば Sentry に送信して早期検出する
      detectAndReportUnknownPatterns(logLineListResult.data);

      return {
        data: parseResult.logInfos,
        errors: logLineListResult.errors,
        totalProcessed: logLineListResult.totalProcessed,
        successCount: logLineListResult.successCount,
        errorCount: logLineListResult.errorCount,
      };
    },
    catch: (e) => {
      // Error type is `never` - unexpected errors should propagate
      throw e;
    },
  });

// ファイルハンドラー機能の再エクスポート
export {
  appendLoglinesToFile,
  createDedupCache,
  getLogLinesByLogFilePathListStreaming,
  getLegacyLogStoreFilePath,
  getLogStoreFilePathsInRange,
  importLogLinesFromPhotoPaths,
};
// 型定義の再エクスポート
export type { VRChatWorldJoinLog, VRChatPlayerJoinLog, VRChatPlayerLeaveLog };

// パーサー機能の再エクスポート
export { convertLogLinesToWorldAndPlayerJoinLogInfos, filterLogLinesByDate };
