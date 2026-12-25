import { createReadStream, promises as fs } from 'node:fs';
import * as path from 'node:path';

import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { pushAll } from '../../../lib/pushAll';
import { FileReplaceFailed, replaceFile } from '../../../lib/replaceFile';

/**
 * 保存したログのファイルの、名前・並び・中身の読み方。
 *
 * これを知っているのはこのファイルだけにする。使う側は、ログがどのファイルにどう入っているかを知らずに、
 * 行だけを受け取る。ほかの場所で名前を組み立てると `rules/ast-grep/log-store-file-access.yml` が検出する。
 */

/** 月に分ける前の版が、すべての行を書いていたファイル */
export const LEGACY_FILE_NAME = 'logStore.txt';

/** その月（`YYYY-MM`）の行を足すファイルの名前 */
export const monthFileName = (yearMonth: string): string =>
  `logStore-${yearMonth}.txt`;

/**
 * 月のフォルダの中の、その月の行を持つファイルか。
 *
 * タイムスタンプ付き（`logStore-YYYY-MM-<日時>.txt`）は、10MB を超えた月を分けて書く版のアプリが残したもの。
 */
export const isMonthFile = (fileName: string): boolean =>
  /(logStore-\d{4}-\d{2}(?:-\d{14})?\.txt$|logStore\.txt$)/.test(fileName);

/** 取り込み元として選ばれたもののうち、ログのファイルか。書き出したフォルダの中では、名前を変えたものも含める */
export const isImportableFile = (filePath: string): boolean =>
  path.extname(filePath) === '.txt' &&
  (path.basename(filePath).includes('logStore') ||
    filePath.includes('vrchat-albums-export'));

/**
 * 読む順に並べる。フォルダごとに古い月から、同じ月では標準の名前、タイムスタンプ付きの古い順になる。
 *
 * ワールド参加の 2 行は、月や分けたファイルをまたぐことがあるので、続きのファイルを続けて読む。
 */
export const inReadingOrder = (filePaths: readonly string[]): string[] => {
  // 拡張子があると、タイムスタンプ付きが標準の名前より先に並ぶ
  const order = (filePath: string) => {
    const { dir, name } = path.parse(filePath);
    return path.join(dir, name);
  };
  return filePaths.toSorted((a, b) => (order(a) < order(b) ? -1 : 1));
};

/**
 * 1 つのファイルから、要る行だけを集める。途中で読めなくなれば、読めた分を返さずに失敗する。
 *
 * 少しずつ読むのは、全体を 1 つの文字列にすると、文字列の長さの上限（約 5 億文字）を超えるファイルを読めないため。
 */
const readFileLines = async (
  filePath: string,
  isNeeded: (line: string) => boolean,
): Promise<string[]> => {
  const lines: string[] = [];
  const isKept = (line: string) => line !== '' && isNeeded(line);
  let unfinishedLine = '';
  for await (const chunk of createReadStream(filePath, { encoding: 'utf8' })) {
    const parts = `${unfinishedLine}${String(chunk)}`.split('\n');
    unfinishedLine = parts.pop() ?? '';
    pushAll(lines, parts.filter(isKept));
  }
  pushAll(lines, [unfinishedLine].filter(isKept));
  return lines;
};

/** 同時に読むファイルの数 */
const READ_CONCURRENCY = 5;

export interface LogFilesContent {
  /** 読めたファイルの行を、渡した順につなげたもの。空の行は含まない */
  lines: string[];
  /** 読めなかったファイル。欠けてはいけない使い方では、1 つでもあれば失敗にする */
  unreadable: { path: string; cause: unknown }[];
}

/**
 * ファイルを渡した順に読み、行をつなげて返す。読めないファイルがあっても、残りを読む。
 *
 * @param options.isNeeded 要る行か。省くとすべての行を返す
 * @param options.onFilesRead 読み始めるときと、何件か読み終えるたびに、読み終えたファイル数と総ファイル数を受け取る
 */
export const readLogFiles = async (
  filePaths: readonly string[],
  options: {
    isNeeded?: (line: string) => boolean;
    onFilesRead?: (filesRead: number, totalFiles: number) => void;
  } = {},
): Promise<LogFilesContent> => {
  const { isNeeded = () => true, onFilesRead } = options;
  const result: LogFilesContent = { lines: [], unreadable: [] };
  onFilesRead?.(0, filePaths.length);
  for (let i = 0; i < filePaths.length; i += READ_CONCURRENCY) {
    const batch = filePaths.slice(i, i + READ_CONCURRENCY);
    const contents = await Promise.allSettled(
      batch.map((filePath) => readFileLines(filePath, isNeeded)),
    );
    for (const [index, content] of contents.entries()) {
      match(content)
        .with({ status: 'fulfilled' }, ({ value }) => {
          pushAll(result.lines, value);
        })
        .with({ status: 'rejected' }, ({ reason }) => {
          result.unreadable.push({ path: batch[index], cause: reason });
        })
        .exhaustive();
    }
    onFilesRead?.(i + batch.length, filePaths.length);
  }
  return result;
};

/**
 * ファイルから、渡した行だけを取り除く。残りの行は、順番も内容も変えない。取り除く行が無ければ、書き換えない。
 * 途中で落ちても、ファイルは元の内容か新しい内容のどちらかになる。
 */
export const removeLinesFromFile = (
  filePath: string,
  removing: ReadonlySet<string>,
): Effect.Effect<void, FileReplaceFailed> =>
  Effect.gen(function* () {
    const content = yield* Effect.tryPromise({
      try: () => fs.readFile(filePath, 'utf8'),
      catch: (cause) =>
        new FileReplaceFailed({
          path: filePath,
          message: toError(cause).message,
          cause,
        }),
    });
    const stored = content.split('\n');
    const remaining = stored.filter((line) => !removing.has(line));
    if (remaining.length !== stored.length) {
      yield* replaceFile(filePath, remaining.join('\n'));
    }
  });
