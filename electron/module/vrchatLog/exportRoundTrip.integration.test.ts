import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { getDB } from '../../lib/db/client';
import {
  vrchatPlayerJoinLogs,
  vrchatPlayerLeaveLogs,
  vrchatWorldJoinLogs,
} from '../../lib/db/schema';
import { eventEmitter } from '../../trpc';
import {
  createLogSyncTestEnv,
  logLine,
} from '../logSync/__tests__/logSyncTestEnv';
import { LOG_SYNC_MODE, syncLogs } from '../logSync/service';
import { vrchatLogRouter } from './vrchatLogController';

const LINES = [
  ...logLine.worldJoin('2025.04.30 23:59:58', 1, 'World: with "marks" (1)'),
  // 同じ秒に入った人たち。名前だけが違う行も、名前にかっこを含む行もある
  logLine.playerJoin('2025.04.30 23:59:59', 1),
  logLine.playerJoin('2025.04.30 23:59:59', 2),
  '2025.04.30 23:59:59 Log        -  [Behaviour] OnPlayerJoined 名前 (仮)',
  // 種別の欄は、VRChat の版によって違う
  '2025.05.01 00:00:00 Debug      -  [Behaviour] OnPlayerLeft Player2',
  logLine.playerLeave('2025.05.01 00:00:00', 1),
  // DB に入らない行
  '2025.05.01 00:10:00 Log        -  VRCApplication: HandleApplicationQuit',
  '2025.05.01 00:11:00 Log        -  [Behaviour] Joining wrld_broken',
];

describe('書き出しと、書き出したものの取り込み', () => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;
  let outputPath: string;
  const caller = vrchatLogRouter().createCaller({ eventEmitter });

  beforeAll(async () => {
    env = await createLogSyncTestEnv();
  });
  beforeEach(() => {
    env.reset();
    outputPath = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'log-export-'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    nodeFs.rmSync(outputPath, { recursive: true, force: true });
  });
  afterAll(() => {
    env.dispose();
  });

  const record = async (lines: readonly string[]) => {
    env.writeRawLog(lines);
    await Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL));
  };
  const exportLogs = (period: { startDate?: Date; endDate?: Date } = {}) =>
    caller.exportLogStoreData({ ...period, outputPath });
  const readExported = (files: readonly string[]) =>
    files.flatMap((file) =>
      nodeFs.readFileSync(file, 'utf8').split('\n').filter(Boolean),
    );
  /** DB の出来事を、比べられる形で返す */
  const readRecords = () => ({
    worlds: getDB()
      .select()
      .from(vrchatWorldJoinLogs)
      .all()
      .map((row) =>
        [
          row.joinDateTime.toISOString(),
          row.worldId,
          row.worldInstanceId,
          row.worldName,
        ].join(' '),
      )
      .toSorted(),
    joined: getDB()
      .select()
      .from(vrchatPlayerJoinLogs)
      .all()
      .map(
        (row) =>
          `${row.joinDateTime.toISOString()} ${row.playerName} ${row.playerId}`,
      )
      .toSorted(),
    left: getDB()
      .select()
      .from(vrchatPlayerLeaveLogs)
      .all()
      .map(
        (row) =>
          `${row.leaveDateTime.toISOString()} ${row.playerName} ${row.playerId}`,
      )
      .toSorted(),
  });
  const deleteLogStore = () => {
    nodeFs.rmSync(env.logStoreDir, { recursive: true, force: true });
  };

  it('書き出して、空のアプリに取り込むと、ログも DB も元と同じになる', async () => {
    await record(LINES);
    const recordsBefore = readRecords();

    const { exportedFiles, totalLogLines } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({
      filePaths: [path.dirname(path.dirname(exportedFiles[0]))],
    });

    expect(totalLogLines).toBe(LINES.length);
    expect(env.readLogStoreLines()).toEqual(LINES);
    expect(recordsBefore.joined).toHaveLength(3);
    expect(readRecords()).toEqual(recordsBefore);
  });

  it('書き出したものを同じアプリに取り込んでも、何も増えない', async () => {
    await record(LINES);
    const recordsBefore = readRecords();

    const { exportedFiles } = await exportLogs();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(env.readLogStoreLines()).toEqual(LINES);
    expect(readRecords()).toEqual(recordsBefore);
  });

  it('古い版が分けて書いたファイルの行も、書き出しに入る', async () => {
    const legacyLines = logLine.worldJoin('2019.05.01 20:00:00', 50);
    const splitLine = logLine.playerJoin('2025.05.01 00:05:00', 51);
    await record(LINES);
    nodeFs.writeFileSync(
      path.join(env.logStoreDir, 'logStore.txt'),
      [...legacyLines, LINES[2]].join('\n'),
    );
    nodeFs.writeFileSync(
      path.join(
        env.logStoreDir,
        '2025-05',
        'logStore-2025-05-20250501120000.txt',
      ),
      `${splitLine}\n${LINES[7]}`,
    );

    const { exportedFiles } = await exportLogs();

    expect(readExported(exportedFiles).toSorted()).toEqual(
      [...legacyLines, ...LINES, splitLine].toSorted(),
    );
  });

  it('DB にだけ残っている出来事も、書き出しに入る', async () => {
    await record(LINES);
    const recordsBefore = readRecords();
    deleteLogStore();

    const { exportedFiles } = await exportLogs();
    env.reset();
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(readRecords()).toEqual(recordsBefore);
  });

  it('プレイヤー ID を持たない古い DB の行があっても、同じ出来事を 2 回書き出さない', async () => {
    await record(LINES);
    getDB().update(vrchatPlayerJoinLogs).set({ playerId: null }).run();

    const { totalLogLines } = await exportLogs();

    expect(totalLogLines).toBe(LINES.length);
  });

  it('期間の最初と最後の秒の行も入り、期間の外の行は入らない', async () => {
    await record(LINES);

    const { exportedFiles } = await exportLogs({
      startDate: new Date(2025, 3, 30, 23, 59, 59),
      endDate: new Date(2025, 4, 1, 0, 10, 0),
    });

    expect(readExported(exportedFiles)).toEqual(LINES.slice(2, 8));
  });

  it('DB にだけ残っている出来事も、期間の両端の秒まで入る', async () => {
    await record(LINES);
    deleteLogStore();

    const { totalLogLines } = await exportLogs({
      startDate: new Date(2025, 3, 30, 23, 59, 59),
      endDate: new Date(2025, 4, 1, 0, 0, 0),
    });

    expect(totalLogLines).toBe(5);
  });

  it('期間がワールド参加の 2 行の間で切れても、2 行をそろえて書き出す', async () => {
    const [idLine] = logLine.worldJoin('2025.05.10 10:00:00', 5);
    const [, nameLine] = logLine.worldJoin('2025.05.10 10:00:01', 5);
    await record([idLine, nameLine]);
    const at = new Date(2025, 4, 10, 10, 0, 0);

    const first = await exportLogs({ endDate: at });
    const second = await exportLogs({ startDate: new Date(+at + 1000) });

    expect(readExported(first.exportedFiles)).toEqual([idLine, nameLine]);
    expect(second).toEqual({ exportedFiles: [], totalLogLines: 0 });
    expect(nodeFs.readdirSync(outputPath)).toHaveLength(1);
  });

  it.each(['America/Los_Angeles', 'Asia/Tokyo', 'Europe/London'])(
    '夏時間の切り替わりをまたぐ記録も、%s で元に戻る',
    async (timeZone) => {
      vi.stubEnv('TZ', timeZone);
      const lines = [
        logLine.playerJoin('2025.03.09 01:59:59', 1),
        logLine.playerJoin('2025.03.09 03:00:00', 2),
        logLine.playerJoin('2025.03.30 02:30:00', 3),
        logLine.playerJoin('2025.10.26 01:30:00', 4),
        logLine.playerJoin('2025.11.02 01:30:00', 5),
      ];
      await record(lines);
      const recordsBefore = readRecords();
      deleteLogStore();

      const { exportedFiles } = await exportLogs();
      env.reset();
      await caller.importLogStoreFiles({ filePaths: exportedFiles });

      expect(env.readLogStoreLines()).toEqual(lines);
      expect(readRecords()).toEqual(recordsBefore);
    },
  );

  it('別の時刻帯の PC で取り込んでも、ログに書かれた日時は変わらない', async () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    await record(LINES);
    const { exportedFiles } = await exportLogs();
    env.reset();

    vi.stubEnv('TZ', 'America/Los_Angeles');
    await caller.importLogStoreFiles({ filePaths: exportedFiles });

    expect(env.readLogStoreLines()).toEqual(LINES);
    expect(
      getDB()
        .select()
        .from(vrchatWorldJoinLogs)
        .all()
        .map((row) => row.joinDateTime),
    ).toEqual([new Date(2025, 3, 30, 23, 59, 58)]);
  });

  it('同じ秒に続けて書き出しても、前の書き出しを上書きしない', async () => {
    await record(LINES);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 5, 1) });

    const first = await exportLogs();
    const second = await exportLogs({ startDate: new Date(2025, 4, 1) });

    expect(readExported(first.exportedFiles)).toEqual(LINES);
    expect(second.totalLogLines).toBe(4);
    expect(nodeFs.readdirSync(outputPath)).toHaveLength(2);
  });

  it('途中で書けなくなったら失敗を伝え、欠けた書き出しを残さない', async () => {
    await record(LINES);
    const open = nodeFs.promises.open;
    vi.spyOn(nodeFs.promises, 'open').mockImplementation(async (...args) => {
      if (String(args[0]).includes('logStore-2025-05.txt')) {
        throw new Error('ENOSPC');
      }
      return open(...args);
    });

    await expect(exportLogs()).rejects.toThrow('ENOSPC');

    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });

  it('読めないログがあれば、欠けたまま書き出さずに失敗する', async () => {
    await record(LINES);
    const readFile = nodeFs.promises.readFile;
    vi.spyOn(nodeFs.promises, 'readFile').mockImplementation((async (
      ...args: Parameters<typeof readFile>
    ) => {
      if (String(args[0]).endsWith('logStore-2025-05.txt')) {
        throw new Error('EIO');
      }
      return readFile(...args);
    }) as typeof readFile);

    await expect(exportLogs()).rejects.toThrow(
      '保存済みのログを読めませんでした: EIO',
    );
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });

  it('記録が無ければ、何も書かずに 0 行と伝える', async () => {
    expect(await exportLogs()).toEqual({ exportedFiles: [], totalLogLines: 0 });
    expect(nodeFs.readdirSync(outputPath)).toEqual([]);
  });
});
