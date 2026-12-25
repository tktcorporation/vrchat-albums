import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VRChatLogFilePathSchema } from '../../vrchatLogFileDir/model';
import { VRChatLogFileError } from '../error';
import {
  getLogLinesByLogFilePathListStreaming,
  getLogLinesByLogFilePathListWithPartialSuccess,
  getLogLinesFromLogFile,
} from './logFileReader';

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

  it('ファイルが無ければ、何も返さない', async () => {
    expect(await collect({ logFilePathList: [] })).toEqual([]);
  });

  it('順に返す読み方では、読めないファイルがあれば失敗する', async () => {
    await expect(
      collect({ logFilePathList: [addFile(1, ['keep 1']), addUnreadable(2)] }),
    ).rejects.toThrow(VRChatLogFileError);
  });

  it('メモリの上限を超えたら、読み続けずに失敗する', async () => {
    const memoryUsage = process.memoryUsage();
    vi.spyOn(process, 'memoryUsage').mockReturnValue({
      ...memoryUsage,
      heapUsed: 200 * 1024 * 1024,
    });

    await expect(
      collect({
        logFilePathList: [addFile(1, ['keep 1'])],
        maxMemoryUsageMB: 100,
      }),
    ).rejects.toThrow('Memory usage exceeded limit');
  });

  it('一部だけの成功を許す読み方では、読めた分と、読めなかったファイルを返す', async () => {
    const unreadable = addUnreadable(2);
    const onFilesRead = vi.fn();

    const result = await getLogLinesByLogFilePathListWithPartialSuccess({
      logFilePathList: [
        addFile(1, ['keep 1', 'other']),
        unreadable,
        addFile(3, ['keep 2']),
      ],
      includesList: ['keep'],
      concurrency: 2,
      onFilesRead,
    });

    expect(result).toMatchObject({
      data: ['keep 1', 'keep 2'],
      errors: [{ path: unreadable.value, error: { code: 'UNKNOWN' } }],
      totalProcessed: 3,
      successCount: 2,
      errorCount: 1,
    });
    expect(onFilesRead.mock.calls).toEqual([
      [2, 3],
      [3, 3],
    ]);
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
