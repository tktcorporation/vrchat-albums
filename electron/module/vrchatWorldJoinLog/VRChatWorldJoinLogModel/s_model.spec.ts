import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import * as client from '../../../lib/db/client';
import type { LogSyncLock } from '../../logSync/lock';
import {
  VRChatWorldIdSchema,
  VRChatWorldInstanceIdSchema,
  VRChatWorldNameSchema,
} from '../../vrchatLog/model';
import type { VRChatWorldJoinLog } from '../../vrchatLog/service';
import * as model from './s_model';

/** テストは 1 件ずつ順に動き、書き込みが重ならないので、排他を取らずに代わりの値を渡す */
const lockStub = {} as LogSyncLock;

const worldJoinLogList: VRChatWorldJoinLog[] = [
  {
    logType: 'worldJoin',
    worldId: VRChatWorldIdSchema.parse(
      'wrld_00000000-0000-0000-0000-000000000001',
    ),
    worldName: VRChatWorldNameSchema.parse('World 1'),
    worldInstanceId: VRChatWorldInstanceIdSchema.parse('10001'),
    joinDate: new Date('2024-01-01T10:00:00Z'),
  },
  {
    logType: 'worldJoin',
    worldId: VRChatWorldIdSchema.parse(
      'wrld_00000000-0000-0000-0000-000000000002',
    ),
    worldName: VRChatWorldNameSchema.parse('World 2'),
    worldInstanceId: VRChatWorldInstanceIdSchema.parse('10002'),
    joinDate: new Date('2024-01-02T10:00:00Z'),
  },
];

describe('module/logInfo/s_model', () => {
  beforeAll(async () => {
    await client.__initTestRDBClient();
  }, 10000);
  afterAll(async () => {
    client.__cleanupTestRDBClient();
  });
  it('has a model', async () => {
    const created = model.insertVRChatWorldJoinLogs(
      lockStub,
      client.getDB(),
      worldJoinLogList,
    );
    expect(created).toHaveLength(2);
  });
  it('findAllVRChatWorldJoinLogList', async () => {
    const result = await model.findAllVRChatWorldJoinLogList();
    expect(result.map((log) => log.worldName)).toEqual(['World 2', 'World 1']);
  });
});
