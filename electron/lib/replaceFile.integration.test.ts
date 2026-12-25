import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect, Exit } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replaceFile } from './replaceFile';

describe('replaceFile', () => {
  let dir: string;
  let filePath: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'replace-file-'));
    filePath = path.join(dir, 'log.txt');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const failRename = (code: string) =>
    vi
      .spyOn(fs, 'rename')
      .mockRejectedValueOnce(Object.assign(new Error(code), { code }));

  it('内容を丸ごと置き換え、一時ファイルを残さない', async () => {
    await fs.writeFile(filePath, '長い元の内容\n2 行目\n');
    await fs.writeFile(`${filePath}.tmp`, '前回の途中で落ちて残ったもの');

    await Effect.runPromise(replaceFile(filePath, '新しい内容\n'));

    expect(await fs.readFile(filePath, 'utf8')).toBe('新しい内容\n');
    expect(await fs.readdir(dir)).toEqual(['log.txt']);
  });

  it('ほかのソフトが一時的に開いていても、待って置き換える', async () => {
    await fs.writeFile(filePath, '元の内容');
    failRename('EPERM');

    await Effect.runPromise(replaceFile(filePath, '新しい内容'));

    expect(await fs.readFile(filePath, 'utf8')).toBe('新しい内容');
  });

  it('置き換えられなければ、元の内容のまま失敗する', async () => {
    await fs.writeFile(filePath, '元の内容');
    failRename('EIO');

    const exit = await Effect.runPromiseExit(replaceFile(filePath, '新しい'));

    expect(Exit.isFailure(exit)).toBe(true);
    expect(await fs.readFile(filePath, 'utf8')).toBe('元の内容');
    expect(await fs.readdir(dir)).toEqual(['log.txt']);
  });
});
