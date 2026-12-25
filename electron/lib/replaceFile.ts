import { promises as fs } from 'node:fs';

import { Data, Effect, Schedule } from 'effect';
import { match, P } from 'ts-pattern';

import { toError } from './errorMapping';

/** ファイルを新しい内容に置き換えられなかった。元のファイルは変わっていない */
export class FileReplaceFailed extends Data.TaggedError('FileReplaceFailed')<{
  path: string;
  message: string;
  cause: unknown;
}> {}

/** Windows で、ウイルス対策ソフトなどが一時的にファイルを開いているときに rename が返すコード */
const isTemporarilyLocked = (error: FileReplaceFailed): boolean =>
  match(error.cause)
    .with({ code: P.union('EPERM', 'EACCES', 'EBUSY') }, () => true)
    .otherwise(() => false);

/** 50ms から倍々に、合計で約 3 秒待つ */
const LOCK_RETRY = {
  while: isTemporarilyLocked,
  schedule: Schedule.exponential('50 millis'),
  times: 6,
};

const attempt = <A>(
  filePath: string,
  task: () => Promise<A>,
): Effect.Effect<A, FileReplaceFailed> =>
  Effect.tryPromise({
    try: task,
    catch: (cause) =>
      new FileReplaceFailed({
        path: filePath,
        message: toError(cause).message,
        cause,
      }),
  });

/** 名前を付け替える。ファイルもフォルダも扱え、一時的に開かれているときは待って試し直す */
export const renameWithRetry = (
  from: string,
  to: string,
): Effect.Effect<void, FileReplaceFailed> =>
  attempt(to, () => fs.rename(from, to)).pipe(Effect.retry(LOCK_RETRY));

const writeAndSync = async (filePath: string, data: Buffer): Promise<void> => {
  const handle = await fs.open(filePath, 'w');
  await handle
    .writeFile(data)
    .then(() => handle.sync())
    .finally(() => handle.close());
};

/**
 * ファイルの内容を丸ごと置き換える。ファイルが無ければ作る。
 *
 * どの時点でアプリや PC が落ちても、ファイルは元の内容か新しい内容のどちらかになる。隣に一時ファイルを書いて
 * ディスクへ同期し、読み直して書いたものと同じだと確かめてから、名前を付け替える。
 *
 * 一時ファイルの名前は固定なので、途中で落ちて残ったものは次の置き換えが上書きする。
 * 同じファイルへの呼び出しは重ねない。直列にするのは呼び出し元の責任とする。
 */
export const replaceFile = (
  filePath: string,
  content: string | Buffer,
): Effect.Effect<void, FileReplaceFailed> => {
  const tempPath = `${filePath}.tmp`;
  return Effect.gen(function* () {
    const data = Buffer.from(content);
    yield* attempt(filePath, () => writeAndSync(tempPath, data));
    const written = yield* attempt(filePath, () => fs.readFile(tempPath));
    if (!written.equals(data)) {
      return yield* new FileReplaceFailed({
        path: filePath,
        message: 'Written content does not match',
        cause: null,
      });
    }
    yield* renameWithRetry(tempPath, filePath);
  }).pipe(
    Effect.tapError(() =>
      Effect.promise(() => fs.rm(tempPath, { force: true }).catch(() => {})),
    ),
  );
};
