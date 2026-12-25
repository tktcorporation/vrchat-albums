import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { withLogSyncLock } from '../logSync/lock';
import { readStoredLinesSkippingUnreadable } from './fileHandlers';
import { readAllStoredLinesOrFail } from './fileHandlers/logStorageManager';
import { type VRChatLogLine, VRChatLogLineSchema } from './model';
import { appendUnstoredLines, createDedupCache } from './service';

/** 実際のファイルで、保存済みの行を失わずに足し、範囲の月をすべて読めることを確かめる */
describe('logStore のファイルの読み書き', () => {
  let userData: string;
  let logStoreDir: string;

  const toLines = (lines: string[]): VRChatLogLine[] =>
    lines.map((line) => VRChatLogLineSchema.parse(line));

  const append = (lines: string[], dedupCache = createDedupCache()) =>
    Effect.runPromise(
      withLogSyncLock((lock) =>
        appendUnstoredLines(lock, { logLines: toLines(lines), dedupCache }),
      ),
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

  it('エディタで保存し直して改行の書き方が変わったファイルにある行も、もう一度書かない', async () => {
    const saved = '2024.05.01 12:00:00 A\r\n2024.05.02 12:00:00 B\r\n';
    seed(monthFile('2024-05'), saved);
    await append(['2024.05.02 12:00:00 B', '2024.05.03 12:00:00 C']);
    expect(read(monthFile('2024-05'))).toBe(`${saved}2024.05.03 12:00:00 C\n`);
  });

  it('保存した行を、古い月から、分けて書かれた古いファイルも続けて返す', async () => {
    seed(monthFile('2024-06'), '2024.06.01 12:00:00 E\n');
    seed(monthFile('2024-05', '-20240520000000'), '2024.05.03 12:00:00 D\n');
    seed(monthFile('2024-05', '-20240515154530'), '2024.05.02 12:00:00 C\n');
    seed(monthFile('2024-05'), '2024.05.01 12:00:00 B\r\n\n');
    seed(path.join(logStoreDir, 'logStore.txt'), '2023.01.01 12:00:00 A');
    const onFilesRead = vi.fn();

    expect(
      await readStoredLinesSkippingUnreadable({ range: 'all', onFilesRead }),
    ).toEqual({
      sections: [
        [
          '2023.01.01 12:00:00 A',
          '2024.05.01 12:00:00 B',
          '2024.05.02 12:00:00 C',
          '2024.05.03 12:00:00 D',
          '2024.06.01 12:00:00 E',
        ],
      ],
      unreadable: [],
      totalFiles: 5,
    });
    expect(onFilesRead.mock.calls).toEqual([
      [0, 5],
      [5, 5],
    ]);
  });

  it('日時を渡すと、その月から今月までを読む', async () => {
    vi.setSystemTime(new Date('2024-04-10T00:00:00'));
    seed(path.join(logStoreDir, 'logStore.txt'), 'legacy\n');
    for (const yearMonth of ['2023-12', '2024-01', '2024-03', '2024-05']) {
      seed(monthFile(yearMonth), `${yearMonth}\n`);
    }

    const { sections } = await readStoredLinesSkippingUnreadable({
      range: { fromMonthOf: new Date('2024-01-15T00:00:00') },
    });

    expect(sections).toEqual([['2024-01', '2024-03']]);
  });

  it('読めないファイルがあっても、残りの行を、その前と後で分けて、読めなかったファイルと一緒に返す', async () => {
    for (const yearMonth of ['2024-01', '2024-03']) {
      seed(monthFile(yearMonth), `${yearMonth}\n`);
    }
    // ファイルの場所にフォルダを置き、読み込みを失敗させる
    nodeFs.mkdirSync(monthFile('2024-02'), { recursive: true });

    expect(await readStoredLinesSkippingUnreadable({ range: 'all' })).toEqual({
      sections: [['2024-01'], ['2024-03']],
      unreadable: [{ path: monthFile('2024-02'), cause: expect.any(Error) }],
      totalFiles: 3,
    });
  });

  it('読めないファイルが先頭・末尾・続きにあっても、読めた行を続いている所ごとに分ける', async () => {
    for (const yearMonth of ['2024-02', '2024-03', '2024-06']) {
      seed(monthFile(yearMonth), `${yearMonth}\n`);
    }
    for (const yearMonth of ['2024-01', '2024-04', '2024-05', '2024-07']) {
      nodeFs.mkdirSync(monthFile(yearMonth), { recursive: true });
    }

    const { sections } = await readStoredLinesSkippingUnreadable({
      range: 'all',
    });

    expect(sections).toEqual([['2024-02', '2024-03'], ['2024-06']]);
  });

  it('月のフォルダを開けなければ、その月のファイルを読めなかったものとして返す', async () => {
    vi.setSystemTime(new Date('2024-04-10T00:00:00'));
    // フォルダの場所にファイルを置き、開けなくする
    seed(path.join(logStoreDir, '2024-04'), '');

    expect(
      await readStoredLinesSkippingUnreadable({
        range: { fromMonthOf: new Date('2024-04-01T00:00:00') },
      }),
    ).toMatchObject({
      sections: [],
      unreadable: [{ path: monthFile('2024-04') }],
    });
  });

  it('ログのフォルダそのものを開けなければ、月を並べずに、フォルダを 1 件だけ返す', async () => {
    seed(logStoreDir, '');

    expect(
      await readStoredLinesSkippingUnreadable({ range: 'all' }),
    ).toMatchObject({ sections: [], unreadable: [{ path: logStoreDir }] });
  });

  it('月に分ける前のファイルがあるのに開けなければ、書き出しに使う読み方は失敗する', async () => {
    nodeFs.mkdirSync(logStoreDir, { recursive: true });
    const legacy = path.join(logStoreDir, 'logStore.txt');
    // 自分を指すリンクは、あるのに開けない
    nodeFs.symlinkSync(legacy, legacy);

    await expect(
      Effect.runPromise(readAllStoredLinesOrFail()),
    ).rejects.toThrow();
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

  it('大きいファイルを区切って読んでも、日本語も行も崩れない', async () => {
    const lines = Array.from(
      { length: 50_000 },
      (_, n) => `2024.05.15 12:00:00 ${'あ🎉'.repeat(n % 7)}${n}`,
    );
    seed(monthFile('2024-05'), lines.join('\n'));

    expect(
      (
        await readStoredLinesSkippingUnreadable({ range: 'all' })
      ).sections.flat(),
    ).toEqual(lines);
  });

  it('1 か月に 20 万行あるファイルを読める', async () => {
    const lineCount = 200_000;
    seed(
      monthFile('2024-05'),
      '2024.05.15 12:00:00 Log        -  [Behaviour] OnPlayerJoined A\n'.repeat(
        lineCount,
      ),
    );
    const { sections } = await readStoredLinesSkippingUnreadable({
      range: 'all',
    });
    expect(sections.flat()).toHaveLength(lineCount);
  });
});
