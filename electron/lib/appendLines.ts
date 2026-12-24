import { promises as fs } from 'node:fs';

import { Effect } from 'effect';

const LF = 0x0a;

/** ファイルの末尾が改行で終わっていないか。空のファイルは、行の途中ではないので false */
const endsInMiddleOfLine = async (handle: fs.FileHandle): Promise<boolean> => {
  const { size } = await handle.stat();
  if (size === 0) {
    return false;
  }
  const lastByte = Buffer.alloc(1);
  await handle.read(lastByte, 0, 1, size - 1);
  return lastByte[0] !== LF;
};

/**
 * テキストファイルの末尾に行を足し、ディスクへ書き終えてから戻る。ファイルが無ければ作る。
 *
 * 作り直せない記録の追記に使うので、次の 3 つを守る。
 * - 追記モードだけで開く。存在を確かめてから書き方を選ぶと、権限やロックで「無い」と見えたファイルを
 *   空から書き直してしまう
 * - 末尾が改行で終わっていなければ、先に改行を足す。書き込みの途中で落ちた後や、末尾に改行の無い
 *   ファイルを写してきた後に足すと、前の行と新しい行が 1 行につながり、両方とも読めなくなる。
 *   末尾の行が途中で切れたものか、改行だけが無い完全な行かは区別できないので、切り捨てずに残す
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
            const separator = (await endsInMiddleOfLine(handle)) ? '\n' : '';
            await handle.appendFile(`${separator}${lines.join('\n')}\n`);
            await handle.sync();
          }),
        (handle) => Effect.promise(() => handle.close()),
      );
