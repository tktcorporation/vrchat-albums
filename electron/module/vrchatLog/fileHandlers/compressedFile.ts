import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { pipeline, type Readable } from 'node:stream';
import { promisify } from 'node:util';
import { createGunzip, gunzip, gzip } from 'node:zlib';

import { Effect } from 'effect';

import { toError } from '../../../lib/errorMapping';
import { FileReplaceFailed, replaceFile } from '../../../lib/replaceFile';
import { createReadStream } from '../../../lib/wrappedFs';

/**
 * 圧縮したログと、圧縮していないログを、同じように読み書きする。圧縮したものかは名前の末尾で見分ける。
 *
 * gzip の圧縮と展開は libuv のスレッドで動くので、Main プロセスの処理を止めない（ADR-005）。
 */

const COMPRESSED_SUFFIX = '.gz';

export const compressedPathOf = (filePath: string): string =>
  `${filePath}${COMPRESSED_SUFFIX}`;

export const isCompressed = (filePath: string): boolean =>
  filePath.endsWith(COMPRESSED_SUFFIX);

const compress = promisify(gzip);
const decompress = promisify(gunzip);

/** ファイルの内容を返す。圧縮したファイルは展開する。壊れていれば、読めた分だけを返さずに失敗する */
export const readLogFile = async (filePath: string): Promise<Buffer> => {
  const data = await fs.readFile(filePath);
  if (!isCompressed(filePath)) {
    return data;
  }
  return decompress(data).catch((cause: unknown) => {
    // zlib のエラーには、どのファイルかが入っていない
    throw new Error(
      `Failed to decompress ${path.basename(filePath)}: ${toError(cause).message}`,
      { cause },
    );
  });
};

/** `readLogFile` の、少しずつ読む版。ファイルを読めないときも、壊れているときも、返したストリームが error を出す */
export const openLogStream = (filePath: string): Readable => {
  const source = createReadStream(filePath);
  if (!isCompressed(filePath)) {
    return source;
  }
  // 失敗は、返したストリームの error で伝わる。pipeline は、展開に失敗したときに、読んでいるファイルも閉じる
  return pipeline(source, createGunzip(), () => {});
};

/**
 * ファイルの内容を丸ごと置き換える。圧縮するファイルは、展開して元と同じになることを確かめてから置き換える。
 * 失敗すれば、元のファイルは変わらない。
 */
export const replaceLogFile = (
  filePath: string,
  content: Buffer,
): Effect.Effect<void, FileReplaceFailed> =>
  isCompressed(filePath)
    ? Effect.tryPromise({
        try: async () => {
          const compressed = await compress(content);
          if (!(await decompress(compressed)).equals(content)) {
            throw new Error('Decompressed content does not match');
          }
          return compressed;
        },
        catch: (cause) =>
          new FileReplaceFailed({
            path: filePath,
            message: toError(cause).message,
            cause,
          }),
      }).pipe(Effect.flatMap((compressed) => replaceFile(filePath, compressed)))
    : replaceFile(filePath, content);
