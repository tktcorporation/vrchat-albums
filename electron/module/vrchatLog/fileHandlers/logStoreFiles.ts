import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { pushAll } from '../../../lib/pushAll';
import { FileReplaceFailed, replaceFile } from '../../../lib/replaceFile';
import type { LogSyncLock } from '../../logSync/lock';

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

/** 画面で知らせるときの、ログのファイルの呼び名。月ごとのファイルなら月（`YYYY-MM`）、ほかはファイルかフォルダの名前 */
export const displayNameOf = (filePath: string): string => {
  const fileName = path.basename(filePath);
  return /^logStore-(\d{4}-\d{2})/.exec(fileName)?.[1] ?? fileName;
};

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

/** 1 度に文字列にする量の目安（バイト） */
const DECODE_SIZE = 1024 * 1024;

/**
 * ファイルから、要る行だけを集める。
 *
 * 行の切れ目で区切りながら文字列にする。全体を 1 つの文字列にすると、文字列の長さの上限（約 5 億文字）を超える
 * ファイルを読めないため。
 */
const readFileLines = async (
  filePath: string,
  isNeeded: (line: string) => boolean,
): Promise<string[]> => {
  const data = await fs.readFile(filePath);
  const lines: string[] = [];
  let start = 0;
  while (start < data.length) {
    const lineEnd = data.indexOf('\n', start + DECODE_SIZE);
    const end = lineEnd === -1 ? data.length : lineEnd + 1;
    pushAll(
      lines,
      data
        .toString('utf8', start, end)
        .split('\n')
        // 改行の書き方を変えるエディタで保存し直すと、行末に付く（変換が重なると 2 つ以上）。付いたままだと、同じ行を別の行とみなす
        .map((line) => (line.endsWith('\r') ? line.replace(/\r+$/, '') : line))
        .filter((line) => line !== '' && isNeeded(line)),
    );
    start = end;
  }
  return lines;
};

/** 同時に読むファイルの数 */
const READ_CONCURRENCY = 5;

export interface LogStoreFilesContent {
  /**
   * 読めたファイルの行を、渡した順につなげたもの。読めないファイルがあれば、その前と後で分ける。
   * つなげて読むと、前のファイルの最後のワールド参加に、後のファイルの別のワールドの名前が付くため。空の行は含まない。
   */
  sections: string[][];
  /** 読めなかったファイル。欠けてはいけない使い方では、1 つでもあれば失敗にする */
  unreadable: { path: string; cause: unknown }[];
}

/**
 * ファイルを渡した順に読み、行を返す。読めないファイルがあっても、残りを読む。
 *
 * @param options.isNeeded 要る行か。省くとすべての行を返す
 * @param options.onFilesRead 読み始めるときと、何件か読み終えるたびに、読み終えたファイル数と総ファイル数を受け取る
 */
export const readLogStoreFiles = async (
  filePaths: readonly string[],
  options: {
    isNeeded?: (line: string) => boolean;
    onFilesRead?: (filesRead: number, totalFiles: number) => void;
  } = {},
): Promise<LogStoreFilesContent> => {
  const { isNeeded = () => true, onFilesRead } = options;
  let section: string[] = [];
  const sections = [section];
  const unreadable: LogStoreFilesContent['unreadable'] = [];
  onFilesRead?.(0, filePaths.length);
  for (let i = 0; i < filePaths.length; i += READ_CONCURRENCY) {
    const batch = filePaths.slice(i, i + READ_CONCURRENCY);
    const contents = await Promise.allSettled(
      batch.map((filePath) => readFileLines(filePath, isNeeded)),
    );
    for (const [index, content] of contents.entries()) {
      match(content)
        .with({ status: 'fulfilled' }, ({ value }) => {
          pushAll(section, value);
        })
        .with({ status: 'rejected' }, ({ reason }) => {
          unreadable.push({ path: batch[index], cause: reason });
          section = [];
          sections.push(section);
        })
        .exhaustive();
    }
    onFilesRead?.(i + batch.length, filePaths.length);
  }
  return { sections: sections.filter(({ length }) => length > 0), unreadable };
};

/**
 * ファイルから、渡した行だけを取り除く。残りの行は、順番も内容も変えない。取り除く行が無ければ、書き換えない。
 * 途中で落ちても、ファイルは元の内容か新しい内容のどちらかになる。
 *
 * 行末の `\r` も含めて比べる。v0.36.1 以前の版は `\r` の付いた行を別の行とみなしたので、前からあった `X\r` の隣に、
 * 取り込みで `X` を足していることがある。`\r` を外して比べると、前からあった方まで消える。
 */
export const removeLinesFromFile = (
  _lock: LogSyncLock,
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
