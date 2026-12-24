import { promises as fs } from 'node:fs';

import * as datefns from 'date-fns';

import { type LogInfo, toLogRecordKey } from '../../logInfo/logRecords';
import { LOG_PATTERNS } from '../constants/logPatterns';
import {
  getLogStoreDir,
  type LogLinesByMonth,
  readMonthLogLines,
} from '../fileHandlers/logStorageManager';
import type { VRChatLogLine } from '../model';
import { convertLogLinesToWorldAndPlayerJoinLogInfos } from '../parsers';
import type { ImportJournal } from './importJournal';

/** 出来事を表す行の目印。ワールド名の行はワールド参加の行の目印も含むので、先に調べる */
const EVENT_PATTERNS = [
  LOG_PATTERNS.WORLD_NAME,
  LOG_PATTERNS.WORLD_JOIN,
  LOG_PATTERNS.PLAYER_JOIN,
  LOG_PATTERNS.PLAYER_LEAVE,
] as const;

const eventPatternOf = (line: string) =>
  EVENT_PATTERNS.find((pattern) => line.includes(pattern));

/** 行の先頭の日時（`YYYY.MM.DD HH:mm:ss`）。文字列の順が日時の順になる */
const timestampOf = (line: string): string => line.slice(0, 19);

const momentOf = (line: string): string =>
  `${timestampOf(line)} ${eventPatternOf(line) ?? ''}`;

const listMonths = async (dir: string): Promise<string[]> => {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}$/.test(entry.name))
    .map((entry) => entry.name)
    .toSorted();
};

/** バックアップに無い行から、出来事として読めるものだけを選ぶ。読めない行は取り込みで増えたとは限らないので残す */
const selectReadableEventLines = (
  lines: readonly VRChatLogLine[],
): VRChatLogLine[] => {
  const readable = new Set(
    convertLogLinesToWorldAndPlayerJoinLogInfos([...lines]).logInfos.map(
      (logInfo: LogInfo) => {
        const { type, at } = toLogRecordKey(logInfo);
        const pattern = {
          worldJoin: LOG_PATTERNS.WORLD_JOIN,
          playerJoin: LOG_PATTERNS.PLAYER_JOIN,
          playerLeave: LOG_PATTERNS.PLAYER_LEAVE,
        }[type];
        return `${datefns.format(at, 'yyyy.MM.dd HH:mm:ss')} ${pattern}`;
      },
    ),
  );
  // ワールド名の行は、直前のワールド参加の行と一緒に扱う
  let lastWorldJoinSelected = false;
  return lines.filter((line) => {
    if (eventPatternOf(line) === LOG_PATTERNS.WORLD_NAME) {
      return lastWorldJoinSelected;
    }
    const selected = readable.has(momentOf(line));
    if (eventPatternOf(line) === LOG_PATTERNS.WORLD_JOIN) {
      lastWorldJoinSelected = selected;
    }
    return selected;
  });
};

/**
 * 取り込み前の全記録の写しを持つバックアップ（v0.34.0 以前の版が作ったもの）から、取り込みで増えたものを求める。
 *
 * 写しは DB の記録から作った行なので、アプリの終了の行や、アプリが読めなかった行は入っていない。
 * 写しをそのまま戻すとそれらを失うため、今の logStore から次の条件をすべて満たす行だけを取り除く。
 * - 出来事として読める
 * - バックアップを作った時刻より前の日時で、写しに無い
 * - 同じ秒・同じ種類の行が写しに無い（同じ秒に続いた行の一部を、DB に登録していないことがある）
 */
export const deriveJournalFromFullCopy = async (props: {
  backupPath: string;
  backupTimestamp: Date;
}): Promise<ImportJournal | null> => {
  const backupMonths = await listMonths(props.backupPath);
  if (backupMonths.length === 0) {
    return null;
  }

  const backupLines = new Set<string>();
  const backupMoments = new Set<string>();
  for (const yearMonth of backupMonths) {
    for (const line of await readMonthLogLines(props.backupPath, yearMonth)) {
      backupLines.add(line);
      backupMoments.add(momentOf(line));
    }
  }

  const backupTimestamp = datefns.format(
    props.backupTimestamp,
    'yyyy.MM.dd HH:mm:ss',
  );
  const addedLines = new Map<string, VRChatLogLine[]>();
  for (const yearMonth of await listMonths(getLogStoreDir())) {
    const missingInBackup = (
      await readMonthLogLines(getLogStoreDir(), yearMonth)
    ).filter(
      (line) =>
        eventPatternOf(line) !== undefined &&
        timestampOf(line) < backupTimestamp &&
        !backupLines.has(line) &&
        !backupMoments.has(momentOf(line)),
    );
    const selected = selectReadableEventLines(missingInBackup);
    if (selected.length > 0) {
      addedLines.set(yearMonth, selected);
    }
  }
  return toJournal(addedLines);
};

const toJournal = (addedLines: LogLinesByMonth): ImportJournal => ({
  version: 1,
  addedLines: Object.fromEntries(
    [...addedLines].map(([yearMonth, lines]) => [yearMonth, [...lines]]),
  ),
  addedRecords: convertLogLinesToWorldAndPlayerJoinLogInfos(
    [...addedLines.values()].flat(),
  ).logInfos.map(toLogRecordKey),
});
