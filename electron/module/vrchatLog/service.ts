import { Effect } from 'effect';

import {
  DETECTION_BROAD_PATTERNS,
  FILTER_PATTERNS,
} from './constants/logPatterns';
import { VRChatLogFileError } from './error';
// ファイルハンドラー機能のインポート
import {
  appendLoglinesToFile,
  createDedupCache,
  getLogLinesByLogFilePathListStreaming,
  importLogLinesFromPhotoPaths,
  readStoredLinesSkippingUnreadable,
} from './fileHandlers';
import { castToVRChatLogLine } from './model';
// パーサー機能のインポート
import {
  convertLogLinesToWorldAndPlayerJoinLogInfos,
  filterLogLinesByDate,
  type VRChatPlayerJoinLog,
  type VRChatPlayerLeaveLog,
  type VRChatWorldJoinLog,
} from './parsers';
import { detectAndReportUnknownPatterns } from './parsers/unknownPatternDetector';
import {
  createPartialSuccessResult,
  type PartialSuccessResult,
} from './types/partialSuccess';

/**
 * VRChatログサービスのメインインターフェース
 * ログファイルの処理と情報抽出を提供
 */

export type LogInfoPartialSuccessResult = PartialSuccessResult<
  (VRChatWorldJoinLog | VRChatPlayerJoinLog | VRChatPlayerLeaveLog)[],
  { path: string; error: VRChatLogFileError }
>;

/** 保存した行のうち、出来事として読む行と、未知の形を見つけるための行に含まれる文字列 */
const LOADED_PATTERNS = [
  ...new Set([...FILTER_PATTERNS, ...DETECTION_BROAD_PATTERNS]),
];

/**
 * 保存したログから、出来事を読む。読めないファイルがあっても、読めた分を返す。
 *
 * @param props.range `StoredLogRange` を参照
 * @param props.onFilesRead `readStoredLinesSkippingUnreadable` を参照
 */
export const loadStoredLogInfos = (
  props: Pick<
    Parameters<typeof readStoredLinesSkippingUnreadable>[0],
    'range' | 'onFilesRead'
  >,
): Effect.Effect<LogInfoPartialSuccessResult> =>
  Effect.promise(async () => {
    const { lines, unreadable, totalFiles } =
      await readStoredLinesSkippingUnreadable({
        ...props,
        isNeeded: (line) =>
          LOADED_PATTERNS.some((pattern) => line.includes(pattern)),
      });
    const logLines = lines.map(castToVRChatLogLine);
    const { logInfos } = convertLogLinesToWorldAndPlayerJoinLogInfos(logLines);

    // 未知の [Behaviour] パターンがあれば Sentry に送信して早期検出する
    detectAndReportUnknownPatterns(logLines);

    return createPartialSuccessResult(
      logInfos,
      unreadable.map(({ path, cause }) => ({
        path,
        error: new VRChatLogFileError({
          code: 'UNKNOWN',
          message: String(cause),
        }),
      })),
      totalFiles,
    );
  });

// ファイルハンドラー機能の再エクスポート
export {
  appendLoglinesToFile,
  createDedupCache,
  getLogLinesByLogFilePathListStreaming,
  importLogLinesFromPhotoPaths,
};
// 型定義の再エクスポート
export type { VRChatWorldJoinLog, VRChatPlayerJoinLog, VRChatPlayerLeaveLog };

// パーサー機能の再エクスポート
export { convertLogLinesToWorldAndPlayerJoinLogInfos, filterLogLinesByDate };
