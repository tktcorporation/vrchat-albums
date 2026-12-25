import { Effect } from 'effect';

import { pushAll } from '../../lib/pushAll';
import {
  DETECTION_BROAD_PATTERNS,
  FILTER_PATTERNS,
} from './constants/logPatterns';
// ファイルハンドラー機能のインポート
import {
  appendUnstoredLines,
  createDedupCache,
  streamRawLogLines,
  registerWorldJoinsFromPhotoPaths,
  readStoredLinesSkippingUnreadable,
} from './fileHandlers';
import { castToVRChatLogLine } from './model';
// パーサー機能のインポート
import {
  parseLogLines,
  filterLogLinesByDate,
  type VRChatPlayerJoinLog,
  type VRChatPlayerLeaveLog,
  type VRChatWorldJoinLog,
} from './parsers';
import { detectAndReportUnknownPatterns } from './parsers/unknownPatternDetector';

/**
 * VRChatログサービスのメインインターフェース
 * ログファイルの処理と情報抽出を提供
 */

/** 保存したログから読んだ出来事 */
export interface StoredLogInfos {
  logInfos: (VRChatWorldJoinLog | VRChatPlayerJoinLog | VRChatPlayerLeaveLog)[];
  /** 読めなかったファイル。その中の出来事は `logInfos` に無い。ログのフォルダを開けなければ、そのフォルダ 1 件になる */
  unreadable: { path: string; cause: unknown }[];
  /** 読もうとしたファイルの数。読めなかったものも含む */
  totalFiles: number;
}

/** 保存した行のうち、パーサーに渡す行と、未知の形を見つけるための行に含まれる文字列 */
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
): Effect.Effect<StoredLogInfos> =>
  Effect.promise(async () => {
    const { sections, unreadable, totalFiles } =
      await readStoredLinesSkippingUnreadable({
        ...props,
        isNeeded: (line) =>
          LOADED_PATTERNS.some((pattern) => line.includes(pattern)),
      });
    const logInfos: StoredLogInfos['logInfos'] = [];
    for (const section of sections) {
      const logLines = section.map(castToVRChatLogLine);
      pushAll(logInfos, parseLogLines(logLines).logInfos);
    }

    // 未知の [Behaviour] パターンがあれば Sentry に送信して早期検出する
    detectAndReportUnknownPatterns(sections.flat().map(castToVRChatLogLine));

    return { logInfos, unreadable, totalFiles };
  });

// ファイルハンドラー機能の再エクスポート
export {
  appendUnstoredLines,
  createDedupCache,
  streamRawLogLines,
  registerWorldJoinsFromPhotoPaths,
};
// 型定義の再エクスポート
export type { VRChatWorldJoinLog, VRChatPlayerJoinLog, VRChatPlayerLeaveLog };

// パーサー機能の再エクスポート
export { parseLogLines, filterLogLinesByDate };
