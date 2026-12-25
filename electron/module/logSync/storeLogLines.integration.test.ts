import { promises as fs } from 'node:fs';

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
import { vrchatPlayerJoinLogs } from '../../lib/db/schema';
import { createLogSyncTestEnv, logLine } from './__tests__/logSyncTestEnv';
import { LOG_SYNC_MODE } from './mode';
import { syncLogs } from './service';

/** ログ同期が、VRChat のログの行を logStore へ失わずに書き写すこと */
describe('ログ同期による logStore への保存', () => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;

  beforeAll(async () => {
    env = await createLogSyncTestEnv();
  });
  beforeEach(() => {
    env.reset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(() => {
    env.dispose();
  });

  const sync = () => Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL));
  const joinedPlayerNames = () =>
    getDB()
      .select()
      .from(vrchatPlayerJoinLogs)
      .all()
      .map((row) => row.playerName);

  it('アプリのメモリの使用量が多くても、ログを保存する', async () => {
    const lines = [
      ...logLine.worldJoin('2025.05.02 10:00:00', 1),
      logLine.playerJoin('2025.05.02 10:00:05', 12),
    ];
    env.writeRawLog(lines);
    const memoryUsage = process.memoryUsage();
    vi.spyOn(process, 'memoryUsage').mockReturnValue({
      ...memoryUsage,
      heapUsed: 4 * 1024 ** 3,
    });

    await sync();

    expect(env.readLogStoreLines()).toEqual(lines);
    expect(joinedPlayerNames()).toEqual(['Player12']);
  });

  it('VRChat が書いている途中の行は、書き終わってから保存する', async () => {
    const world = logLine.worldJoin('2025.05.02 10:00:00', 1);
    const player = logLine.playerJoin('2025.05.02 10:00:05', 12);
    env.writeRawLog(world, {
      unterminated: player.slice(0, player.indexOf('Player12') + 4),
    });
    await sync();
    expect(env.readLogStoreLines()).toEqual(world);
    expect(joinedPlayerNames()).toEqual([]);

    env.writeRawLog([...world, player]);
    await sync();
    expect(env.readLogStoreLines()).toEqual([...world, player]);
    expect(joinedPlayerNames()).toEqual(['Player12']);
  });

  it('保存に失敗した同期は DB へ進まず、次の同期が同じ行を保存する', async () => {
    const lines = [
      ...logLine.worldJoin('2025.05.02 10:00:00', 1),
      logLine.playerJoin('2025.05.02 10:00:05', 1),
    ];
    env.writeRawLog(lines);
    vi.spyOn(fs, 'open').mockRejectedValueOnce(
      Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' }),
    );
    await expect(sync()).rejects.toMatchObject({
      code: 'LOG_STORE_WRITE_FAILED',
      message: 'resource busy or locked',
    });
    expect(joinedPlayerNames()).toEqual([]);

    await sync();
    expect(env.readLogStoreLines()).toEqual(lines);
    expect(joinedPlayerNames()).toEqual(['Player1']);
  });
});
