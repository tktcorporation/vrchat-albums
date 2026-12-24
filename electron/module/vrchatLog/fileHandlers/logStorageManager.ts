import * as nodeFs from 'node:fs';
import path from 'node:path';

import * as datefns from 'date-fns';
import { Cause, Effect, Exit, Option } from 'effect';

import { appendLines } from '../../../lib/appendLines';
import { getHost } from '../../../lib/host';
import { logger } from '../../../lib/logger';
import type { VRChatLogLine, VRChatLogStoreFilePath } from '../model';
import {
  VRChatLogStoreFilePathRegex,
  VRChatLogStoreFilePathSchema,
} from '../model';

/**
 * VRChatログストレージの管理機能
 * ログファイルの保存・読み込み・整理を担当
 */

/**
 * logStoreディレクトリのパスを取得
 * logStoreディレクトリは、VRChatログから抽出した必要な情報のみを保存するディレクトリ
 */
export const getLogStoreDir = (): string => {
  return path.join(getHost().info.paths.userData, 'logStore');
};

/**
 * logStoreディレクトリを初期化
 * ディレクトリが存在しない場合は作成する
 */
export const initLogStoreDir = (): void => {
  const logStoreDir = getLogStoreDir();
  if (!nodeFs.existsSync(logStoreDir)) {
    nodeFs.mkdirSync(logStoreDir, { recursive: true });
  }
};

/** その月の行を足すファイルのパス */
const monthLogStoreFilePath = (yearMonth: string): string =>
  path.join(getLogStoreDir(), yearMonth, `logStore-${yearMonth}.txt`);

/**
 * 旧形式のログファイルパスを取得
 * @returns 旧形式のログファイルパス、存在しない場合はnull
 */
export const getLegacyLogStoreFilePath =
  async (): Promise<VRChatLogStoreFilePath | null> => {
    const legacyPath = path.join(getLogStoreDir(), 'logStore.txt');
    if (!nodeFs.existsSync(legacyPath)) {
      return null;
    }
    return VRChatLogStoreFilePathSchema.parse(legacyPath);
  };

/**
 * 1 か月分のログを持つファイルのパスを、読む順（標準の名前、タイムスタンプ付きの古い順）に返す。
 *
 * 書き込み先は標準の名前の 1 つだけ。タイムスタンプ付き（`logStore-YYYY-MM-<日時>.txt`）は、
 * 10MB を超えた月を分けて書く版のアプリが残したもので、同じ月の一部として読む。
 */
const listMonthLogStoreFiles = (yearMonth: string): string[] => {
  const standardFilePath = monthLogStoreFilePath(yearMonth);
  const monthDir = path.dirname(standardFilePath);
  if (!nodeFs.existsSync(monthDir)) {
    return [];
  }
  return nodeFs
    .readdirSync(monthDir)
    .filter((file) => VRChatLogStoreFilePathRegex.test(file))
    .map((file) => path.join(monthDir, file))
    .toSorted((a, b) => {
      if (a === standardFilePath || b === standardFilePath) {
        return a === standardFilePath ? -1 : 1;
      }
      return a.localeCompare(b);
    });
};

/**
 * 指定された日付範囲のログストアファイルのパスを取得
 * @param startDate 開始日付
 * @param currentDate 終了日付
 * @returns ログストアファイルパスの配列
 */
export const getLogStoreFilePathsInRange = async (
  startDate: Date,
  currentDate: Date,
): Promise<VRChatLogStoreFilePath[]> => {
  const logFilePaths: string[] = [];
  let targetDate = datefns.startOfMonth(startDate);
  const endDate = datefns.endOfMonth(currentDate);

  while (!datefns.isAfter(targetDate, endDate)) {
    const yearMonth = datefns.format(targetDate, 'yyyy-MM');
    const monthFilesExit = Effect.runSyncExit(
      Effect.try({
        try: () => listMonthLogStoreFiles(yearMonth),
        catch: (e) => (e instanceof Error ? e.message : String(e)),
      }),
    );
    if (Exit.isSuccess(monthFilesExit)) {
      logFilePaths.push(...monthFilesExit.value);
    } else {
      // ある月のフォルダを読めなくても、ほかの月は読む
      const failure = Cause.findErrorOption(monthFilesExit.cause);
      logger.warn(
        `Failed to read logStore directory of ${yearMonth}: ${Option.getOrElse(failure, () => 'unknown error')}`,
      );
    }
    targetDate = datefns.addMonths(targetDate, 1);
  }

  return logFilePaths.map((p) => VRChatLogStoreFilePathSchema.parse(p));
};

/**
 * 月（`YYYY-MM`）ごとの、保存済みの行の集合。
 *
 * ログ同期は 1000 行ずつ appendLoglinesToFile を呼ぶ。呼ぶたびに月のファイル全体を読み直さないよう、
 * 同期の開始時に createDedupCache() で作って渡し、読み込みを月ごとに 1 回にする。
 */
export type DedupCache = Map<string, Set<string>>;

/** 重複判定キャッシュを作る。1 回の同期の間だけ使い、使い回さない */
export const createDedupCache = (): DedupCache => new Map();

/** 行の先頭の日付から月を取り出す。日付の無い行は、書き込む時点の月に入れる */
const yearMonthOf = (logLine: string): string => {
  const dateMatch = /^(\d{4})\.(\d{2})\.\d{2}/.exec(logLine);
  return dateMatch
    ? `${dateMatch[1]}-${dateMatch[2]}`
    : datefns.format(new Date(), 'yyyy-MM');
};

/**
 * 1 か月分の保存済みの行をすべて読む。
 * 読めなければ投げて、その月への追記を止める。空とみなして進むと、保存済みの行をもう一度足してしまう
 */
const readStoredLines = (yearMonth: string): Set<string> =>
  new Set(
    listMonthLogStoreFiles(yearMonth)
      .flatMap((filePath) => nodeFs.readFileSync(filePath, 'utf8').split('\n'))
      .filter((line) => line !== ''),
  );

/**
 * まだ保存していないログ行を、その月のファイルに足す。
 *
 * VRChat は古いログを自分で消すので、ここで保存した行は失うと作り直せない。既存のファイルには
 * 追記だけを行い、書き換えも分割もしない。失敗は defect として投げ、呼び出し元（ログ同期）を DB の登録の前で
 * 止める。DB の最新の日時が進まないので、次の同期が同じ行をもう一度足しに来る。
 *
 * @param props.dedupCache 重複判定キャッシュ（省略時は毎回ファイルを読み込む）
 */
export const appendLoglinesToFile = (props: {
  logLines: VRChatLogLine[];
  dedupCache?: DedupCache;
}): Effect.Effect<void> =>
  Effect.gen(function* () {
    const linesByMonth = new Map<string, VRChatLogLine[]>();
    for (const logLine of props.logLines) {
      const yearMonth = yearMonthOf(logLine);
      const monthLines = linesByMonth.get(yearMonth) ?? [];
      monthLines.push(logLine);
      linesByMonth.set(yearMonth, monthLines);
    }

    const dedupCache = props.dedupCache ?? createDedupCache();
    for (const [yearMonth, lines] of linesByMonth) {
      const storedLines =
        dedupCache.get(yearMonth) ??
        (yield* Effect.sync(() => readStoredLines(yearMonth)));
      dedupCache.set(yearMonth, storedLines);

      const newLines = lines.filter((line) => !storedLines.has(line));
      if (newLines.length === 0) {
        continue;
      }

      const filePath = monthLogStoreFilePath(yearMonth);
      yield* Effect.sync(() =>
        nodeFs.mkdirSync(path.dirname(filePath), { recursive: true }),
      );
      yield* appendLines(filePath, newLines);
      for (const line of newLines) {
        storedLines.add(line);
      }
    }
  });
