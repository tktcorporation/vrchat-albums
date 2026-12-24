import * as nodeFs from 'node:fs';
import path from 'node:path';

import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { appendLines } from '../../../lib/appendLines';
import { toError } from '../../../lib/errorMapping';
import { getHost } from '../../../lib/host';
import { logger } from '../../../lib/logger';
import { pushAll } from '../../../lib/pushAll';
import { type FileReplaceFailed, replaceFile } from '../../../lib/replaceFile';
import type { VRChatLogLine, VRChatLogStoreFilePath } from '../model';
import {
  castToVRChatLogLine,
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

/** その月の行を足すファイルのパス */
const monthLogStoreFilePath = (
  yearMonth: string,
  baseDir = getLogStoreDir(),
): string => path.join(baseDir, yearMonth, `logStore-${yearMonth}.txt`);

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
 * フォルダの中身を並べられないときも、名前が決まっている標準のファイルは返す。
 *
 * 書き込み先は標準の名前の 1 つだけ。タイムスタンプ付き（`logStore-YYYY-MM-<日時>.txt`）は、
 * 10MB を超えた月を分けて書く版のアプリが残したもので、同じ月の一部として読む。
 */
const listMonthLogStoreFiles = async (
  yearMonth: string,
  baseDir = getLogStoreDir(),
): Promise<string[]> => {
  const standardFilePath = monthLogStoreFilePath(yearMonth, baseDir);
  const monthDir = path.dirname(standardFilePath);
  const fileNames = await nodeFs.promises
    .readdir(monthDir)
    .catch((error: unknown): string[] =>
      match(error)
        .with({ code: 'ENOENT' }, () => [])
        .otherwise(() => {
          logger.warnWithSentry({
            message: `Failed to list logStore files of ${yearMonth}`,
            stack: toError(error),
          });
          return [path.basename(standardFilePath)];
        }),
    );
  return fileNames
    .filter((fileName) => VRChatLogStoreFilePathRegex.test(fileName))
    .map((fileName) => path.join(monthDir, fileName))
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
  const endDate = datefns.endOfMonth(currentDate);
  for (
    let month = datefns.startOfMonth(startDate);
    !datefns.isAfter(month, endDate);
    month = datefns.addMonths(month, 1)
  ) {
    pushAll(
      logFilePaths,
      await listMonthLogStoreFiles(datefns.format(month, 'yyyy-MM')),
    );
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
 *
 * 読めないファイルがあっても、そのファイルの行を除いて続ける。ここで止めると、分けて書かれた古いファイルが
 * 1 つ壊れただけで新しいログを保存できなくなり、VRChat が元のログを消した時点で失う。続けた場合に起きるのは
 * 同じ行の重複で、後から取り除ける
 */
const readStoredLines = async (yearMonth: string): Promise<Set<string>> => {
  const storedLines = new Set<string>();
  for (const filePath of await listMonthLogStoreFiles(yearMonth)) {
    const content = await nodeFs.promises
      .readFile(filePath, 'utf8')
      .catch((error: unknown) => {
        logger.warnWithSentry({
          message: `Failed to read stored log lines for dedup: ${path.basename(filePath)}`,
          stack: toError(error),
        });
        return '';
      });
    for (const line of content.split('\n')) {
      if (line !== '') {
        storedLines.add(line);
      }
    }
  }
  return storedLines;
};

/**
 * `baseDir`（logStore か、同じ配置のバックアップ）から 1 か月分の行を、書かれた順に読む。
 * 1 つでも読めないファイルがあれば失敗する。行を取り除く判断に使うので、一部だけを読んで進めない
 */
export const readMonthLogLines = async (
  baseDir: string,
  yearMonth: string,
): Promise<VRChatLogLine[]> => {
  const logLines: VRChatLogLine[] = [];
  for (const filePath of await listMonthLogStoreFiles(yearMonth, baseDir)) {
    const content = await nodeFs.promises.readFile(filePath, 'utf8');
    pushAll(
      logLines,
      content
        .split('\n')
        .filter((line) => line !== '')
        .map(castToVRChatLogLine),
    );
  }
  return logLines;
};

/** ログ行を月（`YYYY-MM`）ごとに分けたもの */
export type LogLinesByMonth = ReadonlyMap<string, readonly VRChatLogLine[]>;

const groupByMonth = (logLines: readonly VRChatLogLine[]): LogLinesByMonth => {
  const linesByMonth = new Map<string, VRChatLogLine[]>();
  for (const logLine of logLines) {
    const yearMonth = yearMonthOf(logLine);
    const monthLines = linesByMonth.get(yearMonth) ?? [];
    monthLines.push(logLine);
    linesByMonth.set(yearMonth, monthLines);
  }
  return linesByMonth;
};

/** 渡した行のうち、まだ保存していない行を月ごとに返す。渡した行どうしの重複も 1 つにする */
export const findUnstoredLines = (
  logLines: readonly VRChatLogLine[],
  dedupCache: DedupCache = createDedupCache(),
): Effect.Effect<LogLinesByMonth> =>
  Effect.gen(function* () {
    const unstored = new Map<string, readonly VRChatLogLine[]>();
    for (const [yearMonth, lines] of groupByMonth(logLines)) {
      const storedLines =
        dedupCache.get(yearMonth) ??
        (yield* Effect.promise(() => readStoredLines(yearMonth)));
      dedupCache.set(yearMonth, storedLines);

      const newLines = [
        ...new Set(lines.filter((line) => !storedLines.has(line))),
      ];
      if (newLines.length > 0) {
        unstored.set(yearMonth, newLines);
      }
    }
    return unstored;
  });

/**
 * まだ保存していないログ行を、その月のファイルに足す。
 *
 * VRChat は古いログを自分で消すので、ここで保存した行は失うと作り直せない。既存のファイルには
 * 追記だけを行い、書き換えも分割もしない。書き込みの失敗は defect として投げる。ログ同期はそこで止まって
 * DB の登録へ進まず、DB の最新の日時が変わらないので、次の同期が同じ行をもう一度足しに来る。
 *
 * 同じ月への追記が重なると互いの行を壊すので、ログ同期の排他（`logSync/service.ts` の syncMutex）の中で呼ぶ。
 *
 * @param props.dedupCache 重複判定キャッシュ（省略時は毎回ファイルを読み込む）
 */
export const appendLoglinesToFile = (props: {
  logLines: readonly VRChatLogLine[];
  dedupCache?: DedupCache;
}): Effect.Effect<void> =>
  Effect.gen(function* () {
    const dedupCache = props.dedupCache ?? createDedupCache();
    const unstored = yield* findUnstoredLines(props.logLines, dedupCache);
    for (const [yearMonth, newLines] of unstored) {
      const filePath = monthLogStoreFilePath(yearMonth);
      yield* Effect.promise(() =>
        nodeFs.promises.mkdir(path.dirname(filePath), { recursive: true }),
      );
      yield* appendLines(filePath, newLines);
      const storedLines = dedupCache.get(yearMonth);
      for (const line of newLines) {
        storedLines?.add(line);
      }
    }
  });

/**
 * 保存済みのログから、渡した行だけを取り除く。残りの行は、順番も内容も変えない。
 *
 * 月のファイルを 1 つずつ置き換える。途中で落ちても残す行は必ずどちらかの内容に入っていて、
 * もう一度呼べば続きから取り除ける。ログ同期の排他の中で呼ぶ。
 */
export const removeLogLines = (
  linesByMonth: LogLinesByMonth,
): Effect.Effect<void, FileReplaceFailed> =>
  Effect.gen(function* () {
    for (const [yearMonth, lines] of linesByMonth) {
      const removing: ReadonlySet<string> = new Set(lines);
      for (const filePath of yield* Effect.promise(() =>
        listMonthLogStoreFiles(yearMonth),
      )) {
        const stored = (yield* Effect.promise(() =>
          nodeFs.promises.readFile(filePath, 'utf8'),
        )).split('\n');
        const remaining = stored.filter((line) => !removing.has(line));
        if (remaining.length !== stored.length) {
          yield* replaceFile(filePath, remaining.join('\n'));
        }
      }
    }
  });
