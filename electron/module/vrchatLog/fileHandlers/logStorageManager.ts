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
import type { VRChatLogLine, VRChatLogStoreFilePath } from '../model';
import {
  VRChatLogStoreFilePathRegex,
  VRChatLogStoreFilePathSchema,
} from '../model';
import {
  compressedPathOf,
  createLeftoverFilter,
  readLogFile,
  replaceLogFile,
} from './compressedFile';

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

/** 月に分ける前の版が、すべての行を書いていたファイル */
const LEGACY_FILE_NAME = 'logStore.txt';

/** その月の行を足すファイルのパス */
const monthLogStoreFilePath = (yearMonth: string): string =>
  path.join(getLogStoreDir(), yearMonth, `logStore-${yearMonth}.txt`);

/**
 * 旧形式のログファイルパスを取得
 * @returns 旧形式のログファイルパス、存在しない場合はnull
 */
export const getLegacyLogStoreFilePath =
  async (): Promise<VRChatLogStoreFilePath | null> => {
    const legacyPath = path.join(getLogStoreDir(), LEGACY_FILE_NAME);
    if (!nodeFs.existsSync(legacyPath)) {
      return null;
    }
    return VRChatLogStoreFilePathSchema.parse(legacyPath);
  };

/**
 * 1 か月分のログを持つファイルのパスを、読む順（圧縮したもの、標準の名前、タイムスタンプ付きの古い順）に返す。
 *
 * 足す先は標準の名前の 1 つだけ。圧縮したもの（`logStore-YYYY-MM.txt.gz`）と標準の名前が両方あるのは、圧縮した月に
 * 後から足したときか、圧縮の後で元のファイルを消す前に落ちたとき。タイムスタンプ付き（`logStore-YYYY-MM-<日時>.txt`）は、
 * 10MB を超えた月を分けて書く版のアプリが残したもので、同じ月の一部として読む。
 */
const listMonthLogStoreFiles = async (yearMonth: string): Promise<string[]> => {
  const standardFilePath = monthLogStoreFilePath(yearMonth);
  const monthDir = path.dirname(standardFilePath);
  const fileNames = await nodeFs.promises
    .readdir(monthDir)
    .catch((error: unknown): string[] =>
      match(error)
        .with({ code: 'ENOENT' }, () => [])
        .otherwise(() => {
          throw error;
        }),
    );
  return fileNames
    .filter((fileName) => VRChatLogStoreFilePathRegex.test(fileName))
    .map((fileName) => path.join(monthDir, fileName))
    .toSorted((a, b) => {
      const order = (filePath: string) =>
        match(filePath)
          .with(compressedPathOf(standardFilePath), () => 0)
          .with(standardFilePath, () => 1)
          .otherwise(() => 2);
      return order(a) - order(b) || a.localeCompare(b);
    });
};

/** フォルダの中身を並べられないときも、名前が決まっている、圧縮したものと標準のファイルは返す */
const listMonthLogStoreFilesLeniently = (
  yearMonth: string,
): Promise<string[]> =>
  listMonthLogStoreFiles(yearMonth).catch((error: unknown) => {
    logger.warnWithSentry({
      message: `Failed to list logStore files of ${yearMonth}`,
      stack: toError(error),
    });
    const standardFilePath = monthLogStoreFilePath(yearMonth);
    return [compressedPathOf(standardFilePath), standardFilePath];
  });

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
      await listMonthLogStoreFilesLeniently(datefns.format(month, 'yyyy-MM')),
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
export const yearMonthOf = (logLine: string): string => {
  const dateMatch = /^(\d{4})\.(\d{2})\.\d{2}/.exec(logLine);
  return dateMatch
    ? `${dateMatch[1]}-${dateMatch[2]}`
    : datefns.format(new Date(), 'yyyy-MM');
};

/** 行を選んでファイルを書き直すときの読み方。1 バイトを 1 文字として扱い、文字として読めないバイトも変えずに残す */
const RAW_LINE_ENCODING = 'latin1';

const splitLines = (content: string): string[] =>
  content.split('\n').filter((line) => line !== '');

/**
 * 1 か月分の保存済みの行をすべて読む。追記のときの重複の判定に使う。
 *
 * 読めないファイルがあっても、そのファイルの行を除いて続ける。ここで止めると、分けて書かれた古いファイルが
 * 1 つ壊れただけで新しいログを保存できなくなり、VRChat が元のログを消した時点で失う。続けた場合に起きるのは
 * 同じ行の重複だけで、保存した行は失わない
 */
const readStoredLinesLeniently = async (
  yearMonth: string,
): Promise<Set<string>> => {
  const storedLines = new Set<string>();
  for (const filePath of await listMonthLogStoreFilesLeniently(yearMonth)) {
    const content = await readLogFile(filePath)
      .then(String)
      .catch((error: unknown) => {
        logger.warnWithSentry({
          message: `Failed to read stored log lines for dedup: ${path.basename(filePath)}`,
          stack: toError(error),
        });
        return '';
      });
    for (const line of splitLines(content)) {
      storedLines.add(line);
    }
  }
  return storedLines;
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
    for (const [yearMonth, lines] of groupByMonth(props.logLines)) {
      const storedLines =
        dedupCache.get(yearMonth) ??
        (yield* Effect.promise(() => readStoredLinesLeniently(yearMonth)));
      dedupCache.set(yearMonth, storedLines);

      const newLines = excludeStored(lines, storedLines);
      if (newLines.length === 0) {
        continue;
      }
      yield* appendLinesByMonth(new Map([[yearMonth, newLines]]));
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

const replaceStoredFile = (
  filePath: string,
  content: Buffer,
): Effect.Effect<void, LogStoreAccessFailed> =>
  replaceLogFile(filePath, content).pipe(
    Effect.mapError(
      (error) =>
        new LogStoreAccessFailed({ message: error.message, cause: error }),
    ),
  );

const readLines = (filePath: string) =>
  accessLogStore(() => readLogFile(filePath)).pipe(
    Effect.map((content) => splitLines(String(content))),
  );

/** 1 か月分の保存済みの行を、保存した順に返す。読めないファイルが 1 つでもあれば失敗する */
const readStoredLines = (
  yearMonth: string,
): Effect.Effect<string[], LogStoreAccessFailed> =>
  Effect.gen(function* () {
    const storedLines: string[] = [];
    const excludeLeftover = createLeftoverFilter();
    for (const filePath of yield* accessLogStore(() =>
      listMonthLogStoreFiles(yearMonth),
    )) {
      pushAll(
        storedLines,
        excludeLeftover(filePath, yield* readLines(filePath)),
      );
    }
    return storedLines;
  });

/** 月に分ける前の版が書いた `logStore.txt` の行。ファイルが無ければ空を返す */
const readLegacyLines = (): Effect.Effect<string[], LogStoreAccessFailed> =>
  accessLogStore(() =>
    nodeFs.promises
      .readFile(path.join(getLogStoreDir(), LEGACY_FILE_NAME), 'utf8')
      .catch((error: unknown) =>
        match(error)
          .with({ code: 'ENOENT' }, () => '')
          .otherwise(() => {
            throw error;
          }),
      ),
  ).pipe(Effect.map(splitLines));

/**
 * 渡した月と、その次の月の保存済みの行を、月の順に返す。`logStore.txt` の行も、それぞれの月に入れる。
 *
 * 次の月も読むのは、ワールド参加の名前の行が、ID の行の次の月に入ることがあるため。
 * 読めないファイルが 1 つでもあれば失敗する。
 */
export const readStoredLinesAround = (
  yearMonths: Iterable<string>,
): Effect.Effect<string[], LogStoreAccessFailed> =>
  Effect.gen(function* () {
    const legacyLines = groupByMonth(yield* readLegacyLines());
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
      pushAll(storedLines, yield* readStoredLines(yearMonth));
    }
    return storedLines;
  });

/**
 * 保存済みの行をすべて、月の順に返す。`logStore.txt` の行も、それぞれの月に入れる。
 *
 * 書き出しに使う。一部が欠けたまま「書き出せた」と伝えないよう、読めないファイルが 1 つでもあれば失敗する。
 */
export const readAllStoredLines = (): Effect.Effect<
  { yearMonth: string; line: string }[],
  LogStoreAccessFailed
> =>
  Effect.gen(function* () {
    const legacyLines = groupByMonth(yield* readLegacyLines());
    const months = new Set([
      ...legacyLines.keys(),
      ...(yield* listStoredMonths()),
    ]);
    const storedLines: { yearMonth: string; line: string }[] = [];
    for (const yearMonth of [...months].toSorted()) {
      const lines = new Set([
        ...(legacyLines.get(yearMonth) ?? []),
        ...(yield* readStoredLines(yearMonth)),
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
    const legacyLines = yield* readLegacyLines();
    for (const [yearMonth, lines] of groupByMonth(logLines)) {
      const storedLines = new Set([
        ...legacyLines,
        ...(yield* readStoredLines(yearMonth)),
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
 * もう一度呼べば続きから取り除ける。ログ同期の排他の中で呼ぶ。
 */
export const removeLogLines = (
  linesByMonth: LogLinesByMonth,
): Effect.Effect<void, LogStoreAccessFailed> =>
  Effect.gen(function* () {
    for (const [yearMonth, lines] of linesByMonth) {
      const removing: ReadonlySet<string> = new Set(
        lines.map((line) => Buffer.from(line).toString(RAW_LINE_ENCODING)),
      );
      for (const filePath of yield* accessLogStore(() =>
        listMonthLogStoreFiles(yearMonth),
      )) {
        const content = yield* accessLogStore(() => readLogFile(filePath));
        const stored = content.toString(RAW_LINE_ENCODING).split('\n');
        const remaining = stored.filter((line) => !removing.has(line));
        if (remaining.length !== stored.length) {
          yield* replaceStoredFile(
            filePath,
            Buffer.from(remaining.join('\n'), RAW_LINE_ENCODING),
          );
        }
      }
    }
  });

/** 月のフォルダの名前を、古い順に返す */
const listStoredMonths = (): Effect.Effect<string[], LogStoreAccessFailed> =>
  accessLogStore(() =>
    nodeFs.promises.readdir(getLogStoreDir()).catch((error: unknown) =>
      match(error)
        .with({ code: 'ENOENT' }, (): string[] => [])
        .otherwise(() => {
          throw error;
        }),
    ),
  ).pipe(
    Effect.map((names) =>
      names.filter((name) => /^\d{4}-\d{2}$/.test(name)).toSorted(),
    ),
  );

/**
 * 圧縮する対象の月（今月と先月より前）を、古い順に返す。もう圧縮してある月も含む。
 *
 * 今月と先月を残すのは、VRChat のログが残っている間は、起動や更新のたびに行が増えうるため。
 */
export const findMonthsToCompress = (
  now: Date,
): Effect.Effect<string[], LogStoreAccessFailed> => {
  const lastMonth = datefns.format(datefns.subMonths(now, 1), 'yyyy-MM');
  return listStoredMonths().pipe(
    Effect.map((yearMonths) =>
      yearMonths.filter((yearMonth) => yearMonth < lastMonth),
    ),
  );
};

/**
 * 1 か月分のファイルを、圧縮した 1 つのファイルにまとめる。行の順番は、読む順のまま変えない。
 * もう 1 つにまとまっていれば、何もしない。
 *
 * どこで落ちても、行は必ずどれかのファイルに残る。圧縮したファイルを、展開して元と同じになることを確かめてから置き、
 * 元のファイルはその後で消す。消す前に落ちると両方が残るので、圧縮したファイルに既にある行は足さない。
 * ログ同期の排他の中で呼ぶ。
 */
export const compressMonth = (
  yearMonth: string,
): Effect.Effect<void, LogStoreAccessFailed> =>
  Effect.gen(function* () {
    const filePaths = yield* accessLogStore(() =>
      listMonthLogStoreFiles(yearMonth),
    );
    const readRawLines = (filePath: string) =>
      accessLogStore(() => readLogFile(filePath)).pipe(
        Effect.map((content) =>
          splitLines(content.toString(RAW_LINE_ENCODING)),
        ),
      );
    const compressedPath = compressedPathOf(monthLogStoreFilePath(yearMonth));
    const originalPaths = filePaths.filter(
      (filePath) => filePath !== compressedPath,
    );
    if (originalPaths.length === 0) {
      return;
    }
    const excludeLeftover = createLeftoverFilter();
    const lines: string[] = [];
    let compressedLineCount = 0;
    for (const filePath of filePaths) {
      pushAll(lines, excludeLeftover(filePath, yield* readRawLines(filePath)));
      if (filePath === compressedPath) {
        compressedLineCount = lines.length;
      }
    }
    if (lines.length > compressedLineCount) {
      yield* replaceStoredFile(
        compressedPath,
        Buffer.from([...lines, ''].join('\n'), RAW_LINE_ENCODING),
      );
    }
    for (const originalPath of originalPaths) {
      yield* accessLogStore(() => nodeFs.promises.unlink(originalPath));
    }
  });
