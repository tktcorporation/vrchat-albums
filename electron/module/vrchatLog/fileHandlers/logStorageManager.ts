import * as nodeFs from 'node:fs';
import path from 'node:path';

import * as datefns from 'date-fns';
import { Data, Effect } from 'effect';
import { match } from 'ts-pattern';

import { appendLines } from '../../../lib/appendLines';
import { toError } from '../../../lib/errorMapping';
import { getHost } from '../../../lib/host';
import { logger } from '../../../lib/logger';
import { pushAll } from '../../../lib/pushAll';
import type { LogSyncLock } from '../../logSync/lock';
import type { VRChatLogLine } from '../model';
import {
  inReadingOrder,
  isMonthFile,
  LEGACY_FILE_NAME,
  type LogStoreFilesContent,
  monthFileName,
  readLogStoreFiles,
  removeLinesFromFile,
} from './logStoreFiles';

/**
 * 保存したログ（logStore）の読み書き。
 *
 * 読む関数は、読めないファイルがあるときの動きを名前に出す。
 * - `…OrFail`: 1 つでもあれば失敗する。欠けたまま使うと、記録を失ったり、欠けたものを渡したりする使い方のため
 * - `…SkippingUnreadable`: 読めた分で続ける。止めると、1 つ壊れただけで、ほかの記録まで使えなくなる使い方のため
 */

/**
 * logStoreディレクトリのパスを取得
 * logStoreディレクトリは、VRChatログから抽出した必要な情報のみを保存するディレクトリ
 */
export const getLogStoreDir = (): string => {
  return path.join(getHost().info.paths.userData, 'logStore');
};

/** その月の行を足すファイルのパス */
const monthLogStoreFilePath = (yearMonth: string): string =>
  path.join(getLogStoreDir(), yearMonth, monthFileName(yearMonth));

/** 月に分ける前の版が書いたファイルのパス。無ければ空。あるか分からないときは、読む側が失敗に気付けるよう返す */
const listLegacyFiles = (): Promise<string[]> => {
  const filePath = path.join(getLogStoreDir(), LEGACY_FILE_NAME);
  return nodeFs.promises.access(filePath).then(
    () => [filePath],
    (error: unknown) =>
      match(error)
        .with({ code: 'ENOENT' }, () => [])
        .otherwise(() => [filePath]),
  );
};

/** 1 か月分のログを持つファイルのパスを、読む順に返す */
const listMonthFiles = async (yearMonth: string): Promise<string[]> => {
  const monthDir = path.dirname(monthLogStoreFilePath(yearMonth));
  const fileNames = await nodeFs.promises
    .readdir(monthDir)
    .catch((error: unknown): string[] =>
      match(error)
        .with({ code: 'ENOENT' }, () => [])
        .otherwise(() => {
          throw error;
        }),
    );
  return inReadingOrder(
    fileNames.filter(isMonthFile).map((name) => path.join(monthDir, name)),
  );
};

/** 1 か月分のファイルのパスを返す。フォルダの中身を並べられないときは、名前が決まっている標準のファイルだけを返す */
const listMonthFilesOrStandardOne = (yearMonth: string): Promise<string[]> =>
  listMonthFiles(yearMonth).catch((error: unknown) => {
    logger.warnWithSentry({
      message: `Failed to list logStore files of ${yearMonth}`,
      stack: toError(error),
    });
    return [monthLogStoreFilePath(yearMonth)];
  });

/** 保存したログのうち、どの月から今月までを読むか。月に分ける前の `logStore.txt` は、`all` のときだけ読む */
export type StoredLogRange = 'all' | { readonly fromMonthOf: Date };

/** 保存した行のうち、最も古いものより前の日付 */
const BEFORE_ALL_LOGS = new Date(2000, 0, 1);

/**
 * 保存済みの行を、古い順に返す。DB への登録に使う。
 * 止めると、1 つ壊れただけで、ほかの記録も画面に出せなくなるので、読めないファイルは飛ばして `unreadable` に入れる。
 * ログのフォルダそのものを開けなければ、月を並べず、そのフォルダ 1 件にする。
 *
 * @param props.isNeeded 要る行か。省くとすべての行を返す
 * @param props.onFilesRead 読み始めるときと、何件か読み終えるたびに、読み終えたファイル数と総ファイル数を受け取る
 */
export const readStoredLinesSkippingUnreadable = async (props: {
  range: StoredLogRange;
  isNeeded?: (line: string) => boolean;
  onFilesRead?: (filesRead: number, totalFiles: number) => void;
}): Promise<LogStoreFilesContent & { totalFiles: number }> => {
  const { range } = props;
  const filePaths = range === 'all' ? await listLegacyFiles() : [];
  const end = datefns.endOfMonth(new Date());
  for (
    let month = datefns.startOfMonth(
      range === 'all' ? BEFORE_ALL_LOGS : range.fromMonthOf,
    );
    !datefns.isAfter(month, end);
    month = datefns.addMonths(month, 1)
  ) {
    pushAll(
      filePaths,
      await listMonthFilesOrStandardOne(datefns.format(month, 'yyyy-MM')),
    );
  }
  const content = await readLogStoreFiles(filePaths, {
    isNeeded: props.isNeeded,
    onFilesRead: props.onFilesRead,
  });
  if (content.sections.length > 0) {
    return { ...content, totalFiles: filePaths.length };
  }
  // 1 行も読めなければ、フォルダそのものを開けないのかもしれない。中のファイルを開いたときのエラーでは決められない。
  // 無いだけのときと同じになる OS（Windows）があり、ほかの OS では、ログの無い月まで読めなかったことになる
  const storeDir = getLogStoreDir();
  const storeDirError = await nodeFs.promises.readdir(storeDir).then(
    () => null,
    (cause: unknown) =>
      match(cause)
        .with({ code: 'ENOENT' }, () => null)
        .otherwise(() => ({ path: storeDir, cause })),
  );
  return storeDirError === null
    ? { ...content, totalFiles: filePaths.length }
    : { sections: [], unreadable: [storeDirError], totalFiles: 1 };
};

/**
 * 月（`YYYY-MM`）ごとの、保存済みの行の集合。
 *
 * ログ同期は 1000 行ずつ appendUnstoredLines を呼ぶ。呼ぶたびに月のファイル全体を読み直さないよう、
 * 同期の開始時に createDedupCache() で作って渡し、読み込みを月ごとに 1 回にする。
 */
export type DedupCache = Map<string, Set<string>>;

/** 重複判定キャッシュを作る。1 回の同期の間だけ使い、使い回さない */
export const createDedupCache = (): DedupCache => new Map();

/** 行の先頭の日付から月を取り出す。日付の無い行は、書き込む時点の月に入れる */
export const yearMonthOf = (logLine: string): string => {
  const dateMatch = /^(\d{4})\.(\d{2})\.\d{2}/.exec(logLine);
  return dateMatch
    ? `${dateMatch[1]}-${dateMatch[2]}`
    : datefns.format(new Date(), 'yyyy-MM');
};

/**
 * 1 か月分の保存済みの行をすべて読む。追記のときの重複の判定に使う。
 *
 * 読めないファイルがあっても、そのファイルの行を除いて続ける。ここで止めると、分けて書かれた古いファイルが
 * 1 つ壊れただけで新しいログを保存できなくなり、VRChat が元のログを消した時点で失う。続けた場合に起きるのは
 * 同じ行の重複だけで、保存した行は失わない
 */
const readMonthLinesSkippingUnreadable = async (
  yearMonth: string,
): Promise<Set<string>> => {
  const { sections, unreadable } = await readLogStoreFiles(
    await listMonthFilesOrStandardOne(yearMonth),
  );
  for (const { path: filePath, cause } of unreadable) {
    logger.warnWithSentry({
      message: `Failed to read stored log lines for dedup: ${path.basename(filePath)}`,
      stack: toError(cause),
    });
  }
  return new Set(sections.flat());
};

/** ログ行を月（`YYYY-MM`）ごとに分けたもの */
export type LogLinesByMonth = ReadonlyMap<string, readonly VRChatLogLine[]>;

const groupByMonth = <Line extends string>(
  logLines: readonly Line[],
): ReadonlyMap<string, readonly Line[]> => {
  const linesByMonth = new Map<string, Line[]>();
  for (const logLine of logLines) {
    const yearMonth = yearMonthOf(logLine);
    const monthLines = linesByMonth.get(yearMonth) ?? [];
    monthLines.push(logLine);
    linesByMonth.set(yearMonth, monthLines);
  }
  return linesByMonth;
};

/** まだ保存していない行だけを返す。渡した行どうしの重複も 1 つにする */
const excludeStored = (
  lines: readonly VRChatLogLine[],
  storedLines: ReadonlySet<string>,
): VRChatLogLine[] => [
  ...new Set(lines.filter((line) => !storedLines.has(line))),
];

/** 月ごとの行を、その月のファイルの末尾に足す。既存のファイルは書き換えも分割もしない */
export const appendLinesByMonth = (
  _lock: LogSyncLock,
  linesByMonth: LogLinesByMonth,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    for (const [yearMonth, lines] of linesByMonth) {
      const filePath = monthLogStoreFilePath(yearMonth);
      yield* Effect.promise(() =>
        nodeFs.promises.mkdir(path.dirname(filePath), { recursive: true }),
      );
      yield* appendLines(filePath, lines);
    }
  });

/**
 * まだ保存していないログ行を、その月のファイルに足す。
 *
 * VRChat は古いログを自分で消すので、ここで保存した行は失うと作り直せない。書き込みの失敗は defect として
 * 投げる。ログ同期はそこで止まって DB の登録へ進まず、DB の最新の日時が変わらないので、次の同期が同じ行を
 * もう一度足しに来る。
 *
 * @param props.dedupCache 重複判定キャッシュ（省略時は毎回ファイルを読み込む）
 */
export const appendUnstoredLines = (
  lock: LogSyncLock,
  props: {
    logLines: readonly VRChatLogLine[];
    dedupCache?: DedupCache;
  },
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const dedupCache = props.dedupCache ?? createDedupCache();
    for (const [yearMonth, lines] of groupByMonth(props.logLines)) {
      const storedLines =
        dedupCache.get(yearMonth) ??
        (yield* Effect.promise(() =>
          readMonthLinesSkippingUnreadable(yearMonth),
        ));
      dedupCache.set(yearMonth, storedLines);

      const newLines = excludeStored(lines, storedLines);
      if (newLines.length === 0) {
        continue;
      }
      yield* appendLinesByMonth(lock, new Map([[yearMonth, newLines]]));
      for (const line of newLines) {
        storedLines.add(line);
      }
    }
  });

/** logStore のファイルを読めない、または書き換えられない */
export class LogStoreAccessFailed extends Data.TaggedError(
  'LogStoreAccessFailed',
)<{
  message: string;
  cause: unknown;
}> {}

const accessLogStore = <A>(
  task: () => Promise<A>,
): Effect.Effect<A, LogStoreAccessFailed> =>
  Effect.tryPromise({
    try: task,
    catch: (cause) =>
      new LogStoreAccessFailed({ message: toError(cause).message, cause }),
  });

/** ファイルの行を、渡した順につなげて返す。読めないファイルが 1 つでもあれば失敗する */
const readFilesOrFail = (
  listFiles: () => Promise<string[]>,
): Effect.Effect<string[], LogStoreAccessFailed> =>
  accessLogStore(async () => {
    const { sections, unreadable } = await readLogStoreFiles(await listFiles());
    if (unreadable.length > 0) {
      throw unreadable[0].cause;
    }
    return sections.flat();
  });

/** 1 か月分の保存済みの行を、保存した順に返す。読めないファイルが 1 つでもあれば失敗する */
const readMonthLinesOrFail = (yearMonth: string) =>
  readFilesOrFail(() => listMonthFiles(yearMonth));

/** 月に分ける前の版が書いた `logStore.txt` の行。ファイルが無ければ空を返す */
const readLegacyLinesOrFail = () => readFilesOrFail(listLegacyFiles);

/**
 * 渡した月と、その次の月の保存済みの行を、月の順に返す。`logStore.txt` の行も、それぞれの月に入れる。
 *
 * 次の月も読むのは、ワールド参加の名前の行が、ID の行の次の月に入ることがあるため。
 * 読めないファイルが 1 つでもあれば失敗する。
 */
export const readStoredMonthsWithNextOrFail = (
  yearMonths: Iterable<string>,
): Effect.Effect<string[], LogStoreAccessFailed> =>
  Effect.gen(function* () {
    const legacyLines = groupByMonth(yield* readLegacyLinesOrFail());
    const months = new Set(
      [...yearMonths].flatMap((yearMonth) => {
        const [year, month] = yearMonth.split('-').map(Number);
        // Date の月は 0 から数えるので、month がそのまま次の月になる
        return [yearMonth, datefns.format(new Date(year, month), 'yyyy-MM')];
      }),
    );
    const storedLines: string[] = [];
    for (const yearMonth of [...months].toSorted()) {
      pushAll(storedLines, legacyLines.get(yearMonth) ?? []);
      pushAll(storedLines, yield* readMonthLinesOrFail(yearMonth));
    }
    return storedLines;
  });

/**
 * 保存済みの行をすべて、月の順に返す。`logStore.txt` の行も、それぞれの月に入れる。
 *
 * 書き出しに使う。一部が欠けたまま「書き出せた」と伝えないよう、読めないファイルが 1 つでもあれば失敗する。
 */
export const readAllStoredLinesOrFail = (): Effect.Effect<
  { yearMonth: string; line: string }[],
  LogStoreAccessFailed
> =>
  Effect.gen(function* () {
    const legacyLines = groupByMonth(yield* readLegacyLinesOrFail());
    const names = yield* accessLogStore(() =>
      nodeFs.promises.readdir(getLogStoreDir()).catch((error: unknown) =>
        match(error)
          .with({ code: 'ENOENT' }, (): string[] => [])
          .otherwise(() => {
            throw error;
          }),
      ),
    );
    const months = new Set([
      ...legacyLines.keys(),
      ...names.filter((name) => /^\d{4}-\d{2}$/.test(name)),
    ]);
    const storedLines: { yearMonth: string; line: string }[] = [];
    for (const yearMonth of [...months].toSorted()) {
      const lines = new Set([
        ...(legacyLines.get(yearMonth) ?? []),
        ...(yield* readMonthLinesOrFail(yearMonth)),
      ]);
      for (const line of lines) {
        storedLines.push({ yearMonth, line });
      }
    }
    return storedLines;
  });

/**
 * 渡した行のうち、まだ保存していない行を月ごとに返す。
 *
 * 結果は、取り込みを元に戻すときに取り除く行になる。保存済みの行が混ざると元に戻したときに失うので、
 * 読めないファイルが 1 つでもあれば失敗する。
 */
export const findUnstoredLines = (
  logLines: readonly VRChatLogLine[],
): Effect.Effect<LogLinesByMonth, LogStoreAccessFailed> =>
  Effect.gen(function* () {
    const unstored = new Map<string, readonly VRChatLogLine[]>();
    const legacyLines = yield* readLegacyLinesOrFail();
    for (const [yearMonth, lines] of groupByMonth(logLines)) {
      const storedLines = new Set([
        ...legacyLines,
        ...(yield* readMonthLinesOrFail(yearMonth)),
      ]);
      const newLines = excludeStored(lines, storedLines);
      if (newLines.length > 0) {
        unstored.set(yearMonth, newLines);
      }
    }
    return unstored;
  });

/**
 * 保存済みのログから、渡した行だけを取り除く。残りの行は、順番も内容も変えない。
 *
 * 月のファイルを 1 つずつ置き換える。途中で落ちても残す行は必ずどちらかの内容に入っていて、
 * もう一度呼べば続きから取り除ける。
 */
export const removeLogLines = (
  lock: LogSyncLock,
  linesByMonth: LogLinesByMonth,
): Effect.Effect<void, LogStoreAccessFailed> =>
  Effect.gen(function* () {
    for (const [yearMonth, lines] of linesByMonth) {
      const removing: ReadonlySet<string> = new Set(lines);
      for (const filePath of yield* accessLogStore(() =>
        listMonthFiles(yearMonth),
      )) {
        yield* removeLinesFromFile(lock, filePath, removing).pipe(
          Effect.mapError(
            (error) =>
              new LogStoreAccessFailed({
                message: error.message,
                cause: error,
              }),
          ),
        );
      }
    }
  });
