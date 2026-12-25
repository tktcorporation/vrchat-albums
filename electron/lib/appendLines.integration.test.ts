import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appendLines } from './appendLines';

describe('appendLines', () => {
  let dir: string;
  let filePath: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'append-lines-'));
    filePath = path.join(dir, 'log.txt');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const append = (lines: string[]) =>
    Effect.runPromise(appendLines(filePath, lines));

  it('ファイルが無ければ作り、あれば末尾に足す', async () => {
    await append(['A', 'B']);
    await append(['C']);
    expect(await fs.readFile(filePath, 'utf8')).toBe('A\nB\nC\n');
  });

  it('末尾に改行が無ければ、改行を足してから書く', async () => {
    await fs.writeFile(filePath, 'A');
    await append(['B']);
    expect(await fs.readFile(filePath, 'utf8')).toBe('A\nB\n');
  });

  it('1 回の write が途中までしか書かなくても、残りを書く', async () => {
    const handle = await fs.open(filePath, 'a+');
    const write = handle.write.bind(handle);
    vi.spyOn(handle, 'write').mockImplementation(((
      data: Buffer,
      offset: number,
      length: number,
    ) => write(data, offset, Math.min(length, 3))) as typeof handle.write);
    vi.spyOn(fs, 'open').mockResolvedValue(handle);

    await append(['名前の長い行', 'B']);
    expect(await fs.readFile(filePath, 'utf8')).toBe('名前の長い行\nB\n');
  });

  it('書き込みの途中で失敗したら、元の中身に戻して失敗を返す', async () => {
    await fs.writeFile(filePath, 'A\n');
    const handle = await fs.open(filePath, 'a+');
    const write = handle.write.bind(handle);
    vi.spyOn(handle, 'write')
      .mockImplementationOnce(((data: Buffer) =>
        write(data, 0, 3)) as typeof handle.write)
      .mockRejectedValueOnce(
        Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }),
      );
    vi.spyOn(fs, 'open').mockResolvedValue(handle);

    await expect(append(['BBBBBB'])).rejects.toThrow('no space left');
    expect(await fs.readFile(filePath, 'utf8')).toBe('A\n');
  });

  it('ディスクへの同期に失敗したら、元の中身に戻して失敗を返す', async () => {
    await fs.writeFile(filePath, 'A\n');
    const handle = await fs.open(filePath, 'a+');
    vi.spyOn(handle, 'sync').mockRejectedValueOnce(
      Object.assign(new Error('i/o error'), { code: 'EIO' }),
    );
    vi.spyOn(fs, 'open').mockResolvedValue(handle);

    await expect(append(['B'])).rejects.toThrow('i/o error');
    expect(await fs.readFile(filePath, 'utf8')).toBe('A\n');
  });
});
