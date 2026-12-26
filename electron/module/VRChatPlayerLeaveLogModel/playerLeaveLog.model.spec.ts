import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import * as client from '../../lib/db/client';
import type { LogSyncLock } from '../logSync/lock';
import { insertVRChatPlayerLeaveLogs } from './playerLeaveLog.model';
import { findLatestPlayerLeaveLog } from './playerLeaveLog.service';

/** テストは 1 件ずつ順に動き、書き込みが重ならないので、排他を取らずに代わりの値を渡す */
const lockStub = {} as LogSyncLock;

describe('module/VRChatPlayerLeaveLogModel', () => {
  beforeAll(async () => {
    await client.__initTestRDBClient();
  }, 10000);

  afterAll(() => {
    client.__cleanupTestRDBClient();
  });

  it('creates and reads leave logs', async () => {
    const latestLeave = {
      leaveDateTime: new Date('2024-01-02T10:00:00Z'),
      playerName: 'Bob',
      playerId: 'usr_00000000-0000-0000-0000-000000000002',
    };

    // 登録の順ではなく日時で最新を選ぶことを確かめるため、最新の行を先頭に置く
    const createdLogs = insertVRChatPlayerLeaveLogs(lockStub, client.getDB(), [
      latestLeave,
      {
        leaveDateTime: new Date('2024-01-01T10:00:00Z'),
        playerName: 'Alice',
        playerId: 'usr_00000000-0000-0000-0000-000000000001',
      },
    ]);
    expect(createdLogs).toHaveLength(2);

    expect(await findLatestPlayerLeaveLog()).toMatchObject(latestLeave);
  });
});
