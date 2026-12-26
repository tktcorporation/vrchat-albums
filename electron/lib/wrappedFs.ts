import * as fs from 'node:fs';
import { promisify } from 'node:util';

import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { isNodeError } from './pathExists';

export type FSError = 'ENOENT';

const readdirPromisified = promisify(fs.readdir);
type ReaddirReturn = PromiseType<ReturnType<typeof readdirPromisified>>;
/**
 * 非同期でディレクトリを読み込み、存在しない場合はエラーを返す。
 * VRChat ログ検索処理などで使用される。
 */
export const readdirAsync = (
  ...args: Parameters<typeof readdirPromisified>
): Effect.Effect<
  ReaddirReturn,
  { code: 'ENOENT'; error: NodeJS.ErrnoException }
> =>
  Effect.tryPromise({
    try: () => readdirPromisified(...args),
    catch: (e): { code: 'ENOENT'; error: NodeJS.ErrnoException } => {
      if (!isNodeError(e)) {
        throw e; // 予期しないエラーをre-throw
      }
      return match(e)
        .with({ code: 'ENOENT' }, (ee) => ({ code: ee.code, error: ee }))
        .otherwise((ee) => {
          throw ee; // 分類できないエラーをre-throw
        });
    },
  });

/**
 * fs.existsSync の薄いラッパー
 * ログ保存処理などでファイルの存在確認に利用される
 */
export const existsSyncSafe = (path: string): boolean => {
  return fs.existsSync(path);
};

type PromiseType<T extends PromiseLike<unknown>> =
  T extends PromiseLike<infer P> ? P : never;

/**
 * fs.createReadStream をラップしたユーティリティ。
 * 大きなファイルをストリームとして処理する際に利用される。
 */
export const createReadStream = (
  filePath: string,
  options?: Parameters<typeof fs.createReadStream>[1],
): fs.ReadStream => {
  return fs.createReadStream(filePath, options);
};
