import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { getLogLinesByLogFilePathListWithPartialSuccess } from './fileHandlers';
import { type VRChatLogLine, VRChatLogLineSchema } from './model';
import {
  appendLoglinesToFile,
  createDedupCache,
  getLogStoreFilePathsInRange,
} from './service';

/** 実際のファイルで、保存済みの行を失わずに足し、範囲の月をすべて読めることを確かめる */
describe('logStore のファイルの読み書き', () => {
  let userData: string;
  let logStoreDir: string;

  const toLines = (lines: string[]): VRChatLogLine[] =>
    lines.map((line) => VRChatLogLineSchema.parse(line));

  const append = (lines: string[], dedupCache = createDedupCache()) =>
    Effect.runPromise(
      appendLoglinesToFile({ logLines: toLines(lines), dedupCache }),
    );

  const monthFile = (yearMonth: string, suffix = '') =>
    path.join(logStoreDir, yearMonth, `logStore-${yearMonth}${suffix}.txt`);

  const seed = (filePath: string, content: string) => {
    nodeFs.mkdirSync(path.dirname(filePath), { recursive: true });
    nodeFs.writeFileSync(filePath, content);
  };

  const read = (filePath: string) => nodeFs.readFileSync(filePath, 'utf8');

  beforeEach(() => {
    userData = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'append-loglines-'));
    logStoreDir = path.join(userData, 'logStore');
    registerHost(createTestHost({ paths: { userData } }));
  });

  afterEach(() => {
    vi.useRealTimers();
    nodeFs.rmSync(userData, { recursive: true, force: true });
  });

  it('行が無ければ何も作らない', async () => {
    await append([]);
    expect(nodeFs.existsSync(logStoreDir)).toBe(false);
  });

  it('行の日付の月ごとに分けて書く', async () => {
    await append([
      '2024.01.15 12:00:00 A',
      '2024.02.05 10:15:00 B',
      '2024.01.20 15:30:00 C',
    ]);
    expect(read(monthFile('2024-01'))).toBe(
      '2024.01.15 12:00:00 A\n2024.01.20 15:30:00 C\n',
    );
    expect(read(monthFile('2024-02'))).toBe('2024.02.05 10:15:00 B\n');
  });

  it('日付の無い行は、書き込む時点の月に入れる', async () => {
    vi.useFakeTimers({
      now: new Date('2024-06-20T12:00:00'),
      toFake: ['Date'],
    });
    await append(['no date']);
    expect(read(monthFile('2024-06'))).toBe('no date\n');
  });

  it('既存の行を残し、まだ無い行だけを足す', async () => {
    seed(
      monthFile('2024-01'),
      '2024.01.14 11:00:00 A\n2024.01.14 12:00:00 B\n',
    );
    await append(['2024.01.14 12:00:00 B', '2024.01.15 12:00:00 C']);
    expect(read(monthFile('2024-01'))).toBe(
      '2024.01.14 11:00:00 A\n2024.01.14 12:00:00 B\n2024.01.15 12:00:00 C\n',
    );
  });

  it('末尾に改行が無いファイルへ足しても、前の行とつながらない', async () => {
    seed(monthFile('2024-01'), '2024.01.14 11:00:00 A');
    await append(['2024.01.15 12:00:00 B']);
    expect(read(monthFile('2024-01'))).toBe(
      '2024.01.14 11:00:00 A\n2024.01.15 12:00:00 B\n',
    );
  });

  it('途中で切れた行の後でも、同じ行を完全な形で足し直す', async () => {
    seed(monthFile('2024-01'), '2024.01.14 11:00:00 A\n2024.01.14 12:0');
    await append(['2024.01.14 12:00:00 B']);
    expect(read(monthFile('2024-01')).split('\n')).toContain(
      '2024.01.14 12:00:00 B',
    );
  });

  it('10MB を超えた月に 1000 行ずつ続けて足しても、1 行も失わない', async () => {
    const existing = `${'x'.repeat(1024 * 1024)}\n`.repeat(11);
    seed(monthFile('2024-05'), existing);
    const lines = Array.from(
      { length: 5000 },
      (_, i) => `2024.05.15 12:00:00 Player${i}`,
    );
    const dedupCache = createDedupCache();
    for (let i = 0; i < lines.length; i += 1000) {
      await append(lines.slice(i, i + 1000), dedupCache);
    }

    expect(nodeFs.readdirSync(path.join(logStoreDir, '2024-05'))).toEqual([
      'logStore-2024-05.txt',
    ]);
    expect(read(monthFile('2024-05'))).toBe(`${existing}${lines.join('\n')}\n`);
  });

  it('分けて書かれた古いファイルにある行を、もう一度書かない', async () => {
    seed(monthFile('2024-05'), '2024.05.01 12:00:00 A\n');
    seed(monthFile('2024-05', '-20240515154530'), '2024.05.02 12:00:00 B\n');
    await append(['2024.05.02 12:00:00 B', '2024.05.03 12:00:00 C']);
    expect(read(monthFile('2024-05'))).toBe(
      '2024.05.01 12:00:00 A\n2024.05.03 12:00:00 C\n',
    );
  });

  it('分けて書かれた古いファイルも、標準のファイルの後に続けて読む', async () => {
    seed(monthFile('2024-05'), '');
    seed(monthFile('2024-05', '-20240520000000'), '');
    seed(monthFile('2024-05', '-20240515154530'), '');
    const paths = await getLogStoreFilePathsInRange(
      new Date('2024-05-10T00:00:00'),
      new Date('2024-05-31T23:59:59'),
    );
    expect(paths.map((p) => p.value)).toEqual([
      monthFile('2024-05'),
      monthFile('2024-05', '-20240515154530'),
      monthFile('2024-05', '-20240520000000'),
    ]);
  });

  it('範囲の月のうち、ファイルのある月だけを古い順に返す', async () => {
    for (const yearMonth of ['2023-12', '2024-01', '2024-03', '2024-05']) {
      seed(monthFile(yearMonth), '');
    }
    const paths = await getLogStoreFilePathsInRange(
      new Date('2024-01-15T00:00:00'),
      new Date('2024-04-10T00:00:00'),
    );
    expect(paths.map((p) => p.value)).toEqual([
      monthFile('2024-01'),
      monthFile('2024-03'),
    ]);
  });

  it('分けて書かれた古いファイルが 1 つ読めなくても、新しい行を保存する', async () => {
    seed(monthFile('2024-05'), '2024.05.01 12:00:00 A\n');
    // ファイルの場所にフォルダを置き、読み込みを失敗させる
    nodeFs.mkdirSync(monthFile('2024-05', '-20240515154530'));
    await append(['2024.05.01 12:00:00 A', '2024.05.03 12:00:00 B']);
    expect(read(monthFile('2024-05'))).toBe(
      '2024.05.01 12:00:00 A\n2024.05.03 12:00:00 B\n',
    );
  });

  it('大量の追記と小さな追記が同時に走っても、互いの行を壊さない', async () => {
    const bulk = Array.from(
      { length: 40_000 },
      (_, i) => `2024.05.15 12:00:00 Imported player with a long name ${i}`,
    );
    const small = Array.from(
      { length: 20 },
      (_, i) => `2024.05.16 12:00:00 Synced${i}`,
    );
    await Promise.all([append(bulk), ...small.map((line) => append([line]))]);
    expect(read(monthFile('2024-05')).split('\n').toSorted()).toEqual(
      ['', ...bulk, ...small].toSorted(),
    );
  });

  it('同じ行の追記が同時に走っても、1 行だけ保存する', async () => {
    await Promise.all([
      append(['2024.05.15 12:00:00 A']),
      append(['2024.05.15 12:00:00 A']),
    ]);
    expect(read(monthFile('2024-05'))).toBe('2024.05.15 12:00:00 A\n');
  });

  it('1 か月に 20 万行あるファイルを読める', async () => {
    const lineCount = 200_000;
    seed(
      monthFile('2024-05'),
      '2024.05.15 12:00:00 Log        -  [Behaviour] OnPlayerJoined A\n'.repeat(
        lineCount,
      ),
    );
    const paths = await getLogStoreFilePathsInRange(
      new Date('2024-05-01T00:00:00'),
      new Date('2024-05-31T00:00:00'),
    );
    const result = await getLogLinesByLogFilePathListWithPartialSuccess({
      logFilePathList: paths,
      includesList: ['OnPlayerJoined'],
    });
    expect(result.errors).toEqual([]);
    expect(result.data).toHaveLength(lineCount);
  });
});
