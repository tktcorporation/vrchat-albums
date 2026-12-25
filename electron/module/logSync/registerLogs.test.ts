import * as datefns from 'date-fns';
import { Cause, Effect, Exit } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createInitProgressRunStub } from '../initProgress/__tests__/initProgressRunStub';
import { castToVRChatLogLine } from '../vrchatLog/model';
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

// 登録する出来事が無いテストだけなので、callback がトランザクションを使うことは無い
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

const run = (source: LogSource) =>
  Effect.runPromiseExit(
    withLogSyncLock((lock) =>
      registerLogs(lock, source, createInitProgressRunStub()),
    ),
  );

/** 保存したログを読み始めた日時。すべて読んだなら undefined */
const readStart = () =>
  vi.mocked(vrchatLogService.loadStoredLogInfos).mock.calls[0][0].since;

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
    expect(readStart()).toBeUndefined();
  });

  it('この同期が保存した行があれば、それを使い、保存したログは読まない', async () => {
    await run(APPENDED_LINES);

    expect(
      vrchatLogService.convertLogLinesToWorldAndPlayerJoinLogInfos,
    ).toHaveBeenCalledWith(APPENDED_LINES.appendedLines);
    expect(vrchatLogService.loadStoredLogInfos).not.toHaveBeenCalled();
  });

  it('この同期が保存した行が無ければ、DB の最新の記録の日時から後の、保存したログを読む', async () => {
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

    expect(readStart()).toEqual(latestPlayerJoinDate);
  });

  it('DB が空なら、保存したログを 1 年前から読む', async () => {
    const now = new Date('2024-02-15');
    vi.setSystemTime(now);
    try {
      await run(NO_APPENDED_LINES);
      expect(readStart()).toEqual(datefns.subYears(now, 1));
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

    it('この同期が保存した行を使うときは、予期しない失敗として止まる', async () => {
      const exit = await run(APPENDED_LINES);

      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    });
  });
});
