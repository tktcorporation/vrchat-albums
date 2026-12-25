import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as client from '../../lib/db/client';
import { VRChatPlayerNameSchema } from '../vrchatLog/model';
import * as service from './playerJoinLog.service';

const findLogsBetween = async (start: string, end: string) => {
  const logsByRange = await Effect.runPromise(
    service.getVRChatPlayerJoinLogListByMultipleDateRanges([
      {
        key: 'range',
        start: datefns.parseISO(start),
        end: datefns.parseISO(end),
      },
    ]),
  );
  return logsByRange.range;
};

describe('VRChatPlayerJoinLogModel', () => {
  describe('createVRChatPlayerJoinLogModel', () => {
    beforeAll(async () => {
      await client.__initTestRDBClient();
    }, 10000);
    beforeEach(async () => {
      client.__resetTestRDBClient();
    });
    afterAll(async () => {
      client.__cleanupTestRDBClient();
    });
    it('should create playerJoinLog', async () => {
      const playerJoinLogList = [
        {
          joinDate: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-02T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player2'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
      ];
      await Effect.runPromise(
        service.createVRChatPlayerJoinLogModel(playerJoinLogList),
      );
      const logs = await findLogsBetween(
        '2021-01-01T00:00:00Z',
        '2021-01-03T00:00:00Z',
      );

      expect(
        logs.map((log) => ({
          joinDateTime: log.joinDateTime,
          playerName: log.playerName,
        })),
      ).toEqual([
        {
          joinDateTime: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: 'player1',
        },
        {
          joinDateTime: datefns.parseISO('2021-01-02T00:00:00Z'),
          playerName: 'player2',
        },
      ]);
    });

    it('should handle create duplicated playerJoinLog', async () => {
      const playerJoinLogList = [
        {
          joinDate: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player2'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player2'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
      ];
      await Effect.runPromise(
        service.createVRChatPlayerJoinLogModel(playerJoinLogList),
      );
      const logs = await findLogsBetween(
        '2021-01-01T00:00:00Z',
        '2021-01-04T00:00:00Z',
      );

      expect(
        logs.map((log) => ({
          joinDateTime: log.joinDateTime,
          playerName: log.playerName,
        })),
      ).toEqual([
        {
          joinDateTime: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: 'player1',
        },
        {
          joinDateTime: datefns.parseISO('2021-01-03T00:00:00Z'),
          playerName: 'player2',
        },
      ]);
    });
    it('should handle create duplicated playerJoinLog call twice', async () => {
      const playerJoinLogList = [
        {
          joinDate: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
      ];
      const result1 = await Effect.runPromise(
        service.createVRChatPlayerJoinLogModel(playerJoinLogList),
      );
      expect(
        result1.map((log) => ({
          joinDateTime: log.joinDateTime,
          playerName: log.playerName,
        })),
      ).toEqual([
        {
          joinDateTime: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: 'player1',
        },
      ]);
      // 2回目: DB既存レコードとの重複は INSERT OR IGNORE で無視される。
      // bulkCreate の戻り値にはスキップされたレコードも含まれうるため、
      // 戻り値の件数ではなく下の findAll で DB の最終状態を検証する。
      await Effect.runPromise(
        service.createVRChatPlayerJoinLogModel(playerJoinLogList),
      );

      const logs = await findLogsBetween(
        '2021-01-01T00:00:00Z',
        '2021-01-04T00:00:00Z',
      );

      expect(
        logs.map((log) => ({
          joinDateTime: log.joinDateTime,
          playerName: log.playerName,
        })),
      ).toEqual([
        {
          joinDateTime: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: 'player1',
        },
      ]);
    });

    it('should find latest player join log', async () => {
      const playerJoinLogList = [
        {
          joinDate: datefns.parseISO('2021-01-01T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player1'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
        {
          joinDate: datefns.parseISO('2021-01-02T00:00:00Z'),
          playerName: VRChatPlayerNameSchema.parse('player2'),
          logType: 'playerJoin' as const,
          playerId: null,
        },
      ];
      await Effect.runPromise(
        service.createVRChatPlayerJoinLogModel(playerJoinLogList),
      );

      const value = await Effect.runPromise(service.findLatestPlayerJoinLog());

      expect(value?.playerName).toBe('player2');
      expect(value?.joinDateTime).toEqual(
        datefns.parseISO('2021-01-02T00:00:00Z'),
      );
    });
  });
});
