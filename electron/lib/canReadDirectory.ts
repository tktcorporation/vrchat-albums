import { opendir } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import { Effect } from 'effect';

// 一覧をメモリに展開せず、実際にフォルダを開けることを保存前に確認する。
export const canReadDirectory = async (path: string) => {
  if (!isAbsolute(path)) {
    return false;
  }
  return Effect.runPromise(
    Effect.tryPromise(async () => {
      const directory = await opendir(path);
      await directory.close();
    }).pipe(Effect.isSuccess),
  );
};
