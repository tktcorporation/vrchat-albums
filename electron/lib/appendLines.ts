import { promises as fs } from 'node:fs';

import { Effect } from 'effect';

const LF = 0x0a;

/** ファイルの末尾が改行で終わっていないか。空のファイルは、行の途中ではないので false */
const endsInMiddleOfLine = async (
  handle: fs.FileHandle,
  size: number,
): Promise<boolean> => {
  if (size === 0) {
    return false;
  }
  const lastByte = Buffer.alloc(1);
  await handle.read(lastByte, 0, 1, size - 1);
  return lastByte[0] !== LF;
};

/** 渡したものをすべて書き、ディスクへ同期する。1 回の write は、途中までしか書かずに成功で戻ることがある */
const writeFullyAndSync = async (
  handle: fs.FileHandle,
  data: Buffer,
): Promise<void> => {
  let written = 0;
  while (written < data.length) {
    const { bytesWritten } = await handle.write(
      data,
      written,
      data.length - written,
    );
    written += bytesWritten;
  }
  await handle.sync();
};

/**
 * テキストファイルの末尾に行を足し、ディスクへ書き終えてから戻る。ファイルが無ければ作る。
 * 同じファイルへの呼び出しは重ねない。直列にするのは呼び出し元の責任とする。
 *
 * 作り直せない記録の追記に使うので、次の 4 つを守る。
 * - 追記モードだけで開く。存在を確かめてから書き方を選ぶと、権限やロックで「無い」と見えたファイルを
 *   空から書き直してしまう
 * - 末尾が改行で終わっていなければ、先に改行を足す。書き込みの途中で落ちた後や、末尾に改行の無い
 *   ファイルを写してきた後に足すと、前の行と新しい行が 1 行につながり、両方とも読めなくなる。
 *   末尾の行が途中で切れたものか、改行だけが無い完全な行かは区別できないので、切り捨てずに残す
 * - ディスクの空きが足りないなどで書き込みか同期に失敗したら、元の長さに戻す。途中で切れた行が残ると、
 *   名前の一部だけの人として読まれる。同期していない行が残ると、次の呼び出し元が保存済みと見なして
 *   同期しないまま進む。戻せなくても、次の追記が改行を足すので後の行は壊れない
 * - ディスクへ同期してから戻る。呼び出し元は、この行を保存済みとして DB の登録へ進む
 *
 * 失敗は、ディスクの空きや権限など呼び出し元が直せないものなので defect にする。
 */
export const appendLines = (
  filePath: string,
  lines: readonly string[],
): Effect.Effect<void> =>
  lines.length === 0
    ? Effect.void
    : Effect.acquireUseRelease(
        Effect.promise(() => fs.open(filePath, 'a+')),
        (handle) =>
          Effect.promise(async () => {
            const { size } = await handle.stat();
            const separator = (await endsInMiddleOfLine(handle, size))
              ? '\n'
              : '';
            const data = Buffer.from(`${separator}${lines.join('\n')}\n`);
            await writeFullyAndSync(handle, data).catch(
              async (error: unknown) => {
                // Windows では追記モードのハンドルで切り詰められないので、パスで開き直して切り詰める
                await fs.truncate(filePath, size).catch(() => undefined);
                throw error;
              },
            );
          }),
        (handle) => Effect.promise(() => handle.close()),
      );
