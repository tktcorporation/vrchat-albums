import * as nodeFs from 'node:fs';

import { Effect } from 'effect';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getDB } from '../../lib/db/client';
import {
  vrchatPlayerJoinLogs,
  vrchatPlayerLeaveLogs,
  vrchatWorldJoinLogs,
} from '../../lib/db/schema';
import { createLogSyncTestEnv, logLine } from './__tests__/logSyncTestEnv';
import { LOG_SYNC_MODE, type LogSyncMode } from './mode';
import { syncLogs } from './service';

/** ログ同期が、保存した行を取りこぼさず、重複もさせずに DB へ登録すること */
describe('ログ同期による DB への登録', () => {
  let env: Awaited<ReturnType<typeof createLogSyncTestEnv>>;

  beforeAll(async () => {
    env = await createLogSyncTestEnv();
  });
  beforeEach(() => {
    env.reset();
  });
  afterAll(() => {
    env.dispose();
  });

  const sync = (mode: LogSyncMode) => Effect.runPromise(syncLogs(mode));
  const rowCounts = () => ({
    worldJoins: getDB().select().from(vrchatWorldJoinLogs).all().length,
    playerJoins: getDB().select().from(vrchatPlayerJoinLogs).all().length,
    playerLeaves: getDB().select().from(vrchatPlayerLeaveLogs).all().length,
  });

  it('同じ秒に続く行の途中で同期しても、残りの行を次の同期で登録する', async () => {
    const at = '2025.05.02 10:00:05';
    const written = [
      ...logLine.worldJoin('2025.05.02 10:00:00', 1),
      logLine.playerJoin(at, 1),
      logLine.playerLeave(at, 8),
    ];
    env.writeRawLog(written);
    await sync(LOG_SYNC_MODE.INCREMENTAL);

    env.writeRawLog([
      ...written,
      logLine.playerJoin(at, 2),
      logLine.playerJoin(at, 3),
      logLine.playerLeave(at, 9),
    ]);
    await sync(LOG_SYNC_MODE.INCREMENTAL);

    expect(rowCounts()).toEqual({
      worldJoins: 1,
      playerJoins: 3,
      playerLeaves: 2,
    });
  });

  it('同じログを何度読み直しても、行を増やさない', async () => {
    env.writeRawLog([
      ...logLine.worldJoin('2025.05.02 10:00:00', 1),
      logLine.playerJoin('2025.05.02 10:00:05', 1),
      logLine.playerLeave('2025.05.02 10:30:05', 1),
    ]);
    for (const mode of [
      LOG_SYNC_MODE.FULL,
      LOG_SYNC_MODE.FULL,
      LOG_SYNC_MODE.INCREMENTAL,
    ]) {
      await sync(mode);
    }
    expect(rowCounts()).toEqual({
      worldJoins: 1,
      playerJoins: 1,
      playerLeaves: 1,
    });
  });

  it('読めない月があっても、その前の月の参加に、後の月のワールドの名前を付けない', async () => {
    env.writeRawLog([logLine.playerJoin('2025.05.02 10:00:05', 1)]);
    const [failedJoin] = logLine.worldJoin('2025.01.31 23:00:00', 1);
    const [, laterName] = logLine.worldJoin('2025.03.01 00:00:00', 3);
    const laterWorld = logLine.worldJoin('2025.03.01 10:00:00', 4);
    env.writeMonth('2025-01', [failedJoin]);
    env.writeMonth('2025-03', [laterName, ...laterWorld]);
    // ファイルの場所にフォルダを置き、読み込みを失敗させる
    nodeFs.mkdirSync(env.monthFile('2025-02'), { recursive: true });

    await sync(LOG_SYNC_MODE.FULL);

    expect(
      getDB()
        .select()
        .from(vrchatWorldJoinLogs)
        .all()
        .map((row) => row.worldName),
    ).toEqual(['World 4']);
  });
});
