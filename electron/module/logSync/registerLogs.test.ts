import * as datefns from 'date-fns';
import { Cause, Effect, Exit } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createInitProgressRunStub } from '../initProgress/__tests__/initProgressRunStub';
import { VRChatLogFileError } from '../vrchatLog/error';
import {
  castToVRChatLogLine,
  VRChatPlayerNameSchema,
} from '../vrchatLog/model';
import type { VRChatPlayerJoinLog } from '../vrchatLog/service';
import * as vrchatLogService from '../vrchatLog/service';
import type { VRChatPlayerJoinLogModel } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import * as playerJoinLogService from '../VRChatPlayerJoinLogModel/playerJoinLog.service';
import type { VRChatPlayerLeaveLogModel } from '../VRChatPlayerLeaveLogModel/playerLeaveLog.model';
import * as playerLeaveLogService from '../VRChatPlayerLeaveLogModel/playerLeaveLog.service';
import * as worldJoinLogService from '../vrchatWorldJoinLog/service';
import type { VRChatWorldJoinLogModel } from '../vrchatWorldJoinLog/VRChatWorldJoinLogModel/s_model';
import { withLogSyncLock } from './lock';
import {
  LatestRecordsReadFailed,
  type LogSource,
  registerLogs,
} from './registerLogs';

vi.mock('../vrchatLog/service', () => ({
  convertLogLinesToWorldAndPlayerJoinLogInfos: vi.fn(() => ({ logInfos: [] })),
  loadStoredLogInfos: vi.fn(() =>
    Effect.succeed({
      data: [],
      errors: [],
      totalProcessed: 0,
      successCount: 0,
      errorCount: 0,
    }),
  ),
}));

vi.mock('../vrchatWorldJoinLog/service', () => ({
  findLatestWorldJoinLog: vi.fn(),
}));

vi.mock('../VRChatPlayerJoinLogModel/playerJoinLog.service', () => ({
  findLatestPlayerJoinLog: vi.fn(),
}));

vi.mock('../VRChatPlayerLeaveLogModel/playerLeaveLog.service', () => ({
  findLatestPlayerLeaveLog: vi.fn(),
}));

// 登録そのものは loadLogStore.integration.test.ts が確かめる
vi.mock(import('../logInfo/logRecords'), async (importOriginal) => ({
  ...(await importOriginal()),
  insertLogInfos: () => ({ worldJoins: [], playerJoins: [], playerLeaves: [] }),
}));

vi.mock('../../lib/dbQueue', () => ({
  getDBQueue: () => ({
    transaction: (callback: (tx: unknown) => unknown) =>
      Effect.sync(() => callback({})),
  }),
}));

const NO_APPENDED_LINES: LogSource = {
  kind: 'sinceLatestRecord',
  appendedLines: [],
};
const APPENDED_LINES = {
  kind: 'sinceLatestRecord',
  appendedLines: [castToVRChatLogLine('2025.05.02 10:00:00 Log - 行')],
} satisfies LogSource;

const run = (source: LogSource, progress = createInitProgressRunStub()) =>
  Effect.runPromiseExit(
    withLogSyncLock((lock) => registerLogs(lock, source, progress)),
  );

/** 保存したログのうち、読んだ範囲 */
const readRange = () =>
  vi.mocked(vrchatLogService.loadStoredLogInfos).mock.calls[0][0].range;

describe('registerLogs が読む範囲', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(worldJoinLogService.findLatestWorldJoinLog).mockReturnValue(
      Effect.succeed(null),
    );
    vi.mocked(playerJoinLogService.findLatestPlayerJoinLog).mockReturnValue(
      Effect.succeed(null),
    );
    vi.mocked(playerLeaveLogService.findLatestPlayerLeaveLog).mockResolvedValue(
      null,
    );
  });

  it('allStored なら、保存したログをすべて読む', async () => {
    await run({ kind: 'allStored' });

    expect(vrchatLogService.loadStoredLogInfos).toHaveBeenCalledTimes(1);
    expect(readRange()).toBe('all');
  });

  it('VRChat のログから読んだ行があれば、それを使い、保存したログは読まない', async () => {
    await run(APPENDED_LINES);

    expect(
      vrchatLogService.convertLogLinesToWorldAndPlayerJoinLogInfos,
    ).toHaveBeenCalledWith(APPENDED_LINES.appendedLines);
    expect(vrchatLogService.loadStoredLogInfos).not.toHaveBeenCalled();
  });

  it('VRChat のログから読んだ行が無ければ、DB の最新の記録の日時から後の、保存したログを読む', async () => {
    const latestPlayerJoinDate = new Date('2024-02-12');
    vi.mocked(worldJoinLogService.findLatestWorldJoinLog).mockReturnValue(
      Effect.succeed({
        joinDateTime: new Date('2024-02-10'),
      } as VRChatWorldJoinLogModel),
    );
    vi.mocked(playerJoinLogService.findLatestPlayerJoinLog).mockReturnValue(
      Effect.succeed({
        joinDateTime: latestPlayerJoinDate,
      } as VRChatPlayerJoinLogModel),
    );
    vi.mocked(playerLeaveLogService.findLatestPlayerLeaveLog).mockResolvedValue(
      { leaveDateTime: new Date('2024-02-08') } as VRChatPlayerLeaveLogModel,
    );

    await run(NO_APPENDED_LINES);

    expect(readRange()).toEqual({ fromMonthOf: latestPlayerJoinDate });
  });

  it('VRChat のログから読んだ行も DB の記録も無ければ、保存したログを 1 年前から読む', async () => {
    const now = new Date('2024-02-15');
    vi.setSystemTime(now);
    try {
      await run(NO_APPENDED_LINES);
      expect(readRange()).toEqual({ fromMonthOf: datefns.subYears(now, 1) });
    } finally {
      vi.useRealTimers();
    }
  });

  describe('DB の最新の記録を読めないとき', () => {
    beforeEach(() => {
      vi.mocked(
        playerLeaveLogService.findLatestPlayerLeaveLog,
      ).mockRejectedValue(new Error('database is broken'));
    });

    it('保存したログを読む範囲を決められないので、型付きのエラーで失敗する', async () => {
      const exit = await run(NO_APPENDED_LINES);

      expect(exit).toEqual(
        Exit.fail(
          new LatestRecordsReadFailed({ message: 'database is broken' }),
        ),
      );
    });

    it('VRChat のログから読んだ行を使うときは、予期しない失敗として止まる', async () => {
      const exit = await run(APPENDED_LINES);

      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    });
  });

  describe('保存したログに、読めないファイルがあるとき', () => {
    const error = new VRChatLogFileError({
      code: 'UNKNOWN',
      message: 'broken',
    });
    const readResult = (successCount: number) =>
      Effect.succeed({
        data: [],
        errors: [{ path: 'logStore-2024-02.txt', error }],
        totalProcessed: successCount + 1,
        successCount,
        errorCount: 1,
      });

    it('読めたファイルがあれば、読めた分だけで続ける', async () => {
      vi.mocked(vrchatLogService.loadStoredLogInfos).mockReturnValueOnce(
        readResult(1),
      );

      expect(Exit.isSuccess(await run({ kind: 'allStored' }))).toBe(true);
    });

    it('1 つも読めなければ失敗する', async () => {
      vi.mocked(vrchatLogService.loadStoredLogInfos).mockReturnValueOnce(
        readResult(0),
      );

      expect(await run({ kind: 'allStored' })).toEqual(Exit.fail(error));
    });
  });

  it('登録の進捗は、保存したログを読んだら 40% から、読まなければ 0% から始める', async () => {
    const logInfo: VRChatPlayerJoinLog = {
      logType: 'playerJoin',
      joinDate: new Date('2024-02-12'),
      playerName: VRChatPlayerNameSchema.parse('Player1'),
      playerId: null,
    };
    vi.mocked(vrchatLogService.loadStoredLogInfos).mockReturnValueOnce(
      Effect.succeed({
        data: [logInfo],
        errors: [],
        totalProcessed: 1,
        successCount: 1,
        errorCount: 0,
      }),
    );
    vi.mocked(
      vrchatLogService.convertLogLinesToWorldAndPlayerJoinLogInfos,
    ).mockReturnValueOnce({ logInfos: [logInfo], errors: [] });
    /** 0 件を登録した時点の、登録の進捗 */
    const insertStart = async (source: LogSource) => {
      const progress = createInitProgressRunStub();
      await run(source, progress);
      return vi
        .mocked(progress.stage)
        .mock.calls.find(([, , details]) => details?.unit === 'logs')?.[1];
    };

    expect(await insertStart({ kind: 'allStored' })).toBe(40);
    expect(await insertStart(APPENDED_LINES)).toBe(0);
  });

  it('登録する出来事が無くても、登録が終わったことを進捗に伝える', async () => {
    const progress = createInitProgressRunStub();

    await run({ kind: 'allStored' }, progress);

    expect(progress.stage).toHaveBeenLastCalledWith('log_load', 100, {
      current: 0,
      total: 0,
      unit: 'logs',
    });
    expect(progress.dbUpdated).toHaveBeenCalledWith({ logsChanged: true });
  });
});
