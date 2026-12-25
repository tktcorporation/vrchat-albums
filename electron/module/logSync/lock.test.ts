import { describe, expect, it } from 'vitest';

import { removeLogLines } from '../vrchatLog/fileHandlers/logStorageManager';

describe('LogSyncLock', () => {
  it('排他を取らずに、保存したログを書き換えるコードは型検査を通らない', () => {
    // @ts-expect-error 排他を取った処理だけが LogSyncLock を持つ
    const writeWithoutLock = () => removeLogLines({}, new Map());

    expect(writeWithoutLock).toBeTypeOf('function');
  });
});
