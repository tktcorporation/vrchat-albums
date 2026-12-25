import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VRChatLogFilePathSchema } from '../../vrchatLogFileDir/model';
import { VRChatLogFileError } from '../error';
import {
  getLogLinesByLogFilePathListStreaming,
  getLogLinesFromLogFile,
} from './logFileReader';

/** 使われていないメモリを、すぐに片付ける */
const collectGarbage = (): void => {
  setFlagsFromString('--expose_gc');
  runInNewContext('gc')();
};

/** VRChat が書き込んでいる途中のログを読むときの、最後の行の扱い */
describe('getLogLinesFromLogFile の skipUnterminatedLastLine', () => {
  let dir: string;

  beforeEach(() => {
    dir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'log-file-reader-'));
  });

  afterEach(() => {
    nodeFs.rmSync(dir, { recursive: true, force: true });
  });

  const read = (content: string, skipUnterminatedLastLine: boolean) => {
    const filePath = path.join(dir, 'output_log_2024-01-01_00-00-00.txt');
    nodeFs.writeFileSync(filePath, content);
    return Effect.runPromise(
      getLogLinesFromLogFile({
        logFilePath: VRChatLogFilePathSchema.parse(filePath),
        includesList: ['keep'],
        skipUnterminatedLastLine,
      }),
    );
  };

  it('改行で終わっていない最後の行を読まない', async () => {
    expect(await read('keep 1\nkeep 2', true)).toEqual(['keep 1']);
  });

  it('改行で終わっていれば、最後の行も読む', async () => {
    expect(await read('keep 1\r\nkeep 2\r\n', true)).toEqual([
      'keep 1',
      'keep 2',
    ]);
  });

  it('切れた行が抽出の対象でなければ、前の行を落とさない', async () => {
    expect(await read('keep 1\nother', true)).toEqual(['keep 1']);
  });

  it('指定しなければ、改行の無い最後の行も読む', async () => {
    expect(await read('keep 1\nkeep 2', false)).toEqual(['keep 1', 'keep 2']);
  });
});

describe('複数のログファイルの読み込み', () => {
  let dir: string;

  beforeEach(() => {
    dir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'log-file-reader-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    nodeFs.rmSync(dir, { recursive: true, force: true });
  });

  const addFile = (n: number, lines: readonly string[]) => {
    const filePath = path.join(dir, `output_log_2024-01-0${n}_00-00-00.txt`);
    nodeFs.writeFileSync(filePath, lines.map((line) => `${line}\n`).join(''));
    return VRChatLogFilePathSchema.parse(filePath);
  };
  /** 存在するが読めないパス。フォルダなので、開くと失敗する */
  const addUnreadable = (n: number) => {
    const filePath = path.join(dir, `output_log_2024-01-0${n}_00-00-00.txt`);
    nodeFs.mkdirSync(filePath);
    return VRChatLogFilePathSchema.parse(filePath);
  };
  const collect = async (
    options: Omit<
      Parameters<typeof getLogLinesByLogFilePathListStreaming>[0],
      'includesList'
    >,
  ) => {
    const batches: string[][] = [];
    for await (const batch of getLogLinesByLogFilePathListStreaming({
      includesList: ['keep'],
      ...options,
    })) {
      batches.push(batch);
    }
    return batches;
  };

  it('並列に読んでも、ファイルの順のまま、決めた行数ずつ返す', async () => {
    const onFilesRead = vi.fn();
    const logFilePathList = [
      addFile(1, ['keep 1', 'other', 'keep 2', 'keep 3']),
      addFile(2, []),
      addFile(3, ['keep 4', 'keep 5']),
    ];

    expect(
      await collect({
        logFilePathList,
        concurrency: 2,
        batchSize: 2,
        onFilesRead,
      }),
    ).toEqual([['keep 1', 'keep 2'], ['keep 3', 'keep 4'], ['keep 5']]);
    expect(onFilesRead.mock.calls).toEqual([
      [2, 3],
      [3, 3],
    ]);
  });

  it('要る行を持っていても、ログの残りの部分はメモリに残らない', async () => {
    const padding = 'x'.repeat(1000);
    const logFilePathList = [1, 2, 3, 4].map((n) =>
      addFile(
        n,
        Array.from({ length: 10_000 }, (_, i) =>
          i % 20 === 0 ? `keep this line ${n}-${i}` : `other ${padding}`,
        ),
      ),
    );
    collectGarbage();
    const heapBefore = process.memoryUsage().heapUsed;

    const batches = await collect({ logFilePathList });
    collectGarbage();
    const heldBytes = process.memoryUsage().heapUsed - heapBefore;

    expect(batches.flat()).toHaveLength(2000);
    // ログは約 40 MB、要る行は約 50 KB
    expect(heldBytes).toBeLessThan(10 * 1024 * 1024);
  });

  it('ファイルが無ければ、何も返さない', async () => {
    expect(await collect({ logFilePathList: [] })).toEqual([]);
  });

  it('順に返す読み方では、読めないファイルがあれば失敗する', async () => {
    await expect(
      collect({ logFilePathList: [addFile(1, ['keep 1']), addUnreadable(2)] }),
    ).rejects.toThrow(VRChatLogFileError);
  });
});

describe('VRChat のログファイルのパス', () => {
  it.each(['/logs/invalid.txt', '/logs/output_log_1.log', ''])(
    'VRChat のログの名前でない「%s」は受け付けない',
    (value) => {
      expect(VRChatLogFilePathSchema.safeParse(value).success).toBe(false);
    },
  );
});
