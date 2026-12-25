import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createInitProgressRunStub } from '../initProgress/__tests__/initProgressRunStub';
import {
  beginInitProgressRun,
  type InitProgressRun,
} from '../initProgress/emitter';
import { VRChatLogFileError } from '../vrchatLog/error';
import { VRChatLogLineSchema } from '../vrchatLog/model';
import type { VRChatPhotoPathModel } from '../vrchatPhoto/model/vrchatPhotoPath.model';
import { appendRawLogs } from './appendRawLogs';
import { runWithLogSyncLock } from './lock';
import { LOG_SYNC_MODE } from './mode';
import { type RegisteredLogs, registerLogs } from './registerLogs';
import { registerPhotos } from './registerPhotos';
import { syncLogs, syncLogsHoldingLock } from './service';

vi.mock('./registerLogs', () => ({ registerLogs: vi.fn() }));

vi.mock('./registerPhotos', () => ({ registerPhotos: vi.fn() }));

vi.mock('./appendRawLogs', () => ({ appendRawLogs: vi.fn() }));

vi.mock('../initProgress/emitter', () => ({
  beginInitProgressRun: vi.fn(),
}));

vi.mock('../worldJoinImage/service', () => ({
  generateMissingWorldJoinImages: vi.fn(() => Effect.succeed([])),
}));

vi.mock('../settingStore', () => ({
  getSettingStore: vi.fn(() => ({
    getWorldJoinImageGenerationEnabled: vi.fn(() => false),
    getVRChatPhotoDir: vi.fn(() => null),
  })),
}));

vi.mock('../vrchatPhoto/vrchatPhoto.service', () => ({
  getVRChatPhotoDirPath: vi.fn(() => ({ value: '/tmp/photos' })),
}));

const mockAppend = vi.mocked(appendRawLogs);
const mockRegisterLogs = vi.mocked(registerLogs);
const mockRegisterPhotos = vi.mocked(registerPhotos);

const NO_REGISTERED_LOGS: RegisteredLogs = {
  createdWorldJoinLogModelList: [],
  createdPlayerJoinLogModelList: [],
  createdPlayerLeaveLogModelList: [],
  unreadableLogFiles: [],
};

const RAW_LOG_LINES = [VRChatLogLineSchema.parse('2024.02.12 10:00:00 A')];

let syncRun: InitProgressRun;

describe('syncLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    syncRun = createInitProgressRunStub('sync');
    vi.mocked(beginInitProgressRun).mockImplementation(() => syncRun);
    mockRegisterPhotos.mockReturnValue(Effect.succeed([]));
  });

  it.each([LOG_SYNC_MODE.FULL, LOG_SYNC_MODE.INCREMENTAL])(
    '%s の同期は、ログを保存し、ログを登録してから、同じモードで写真を登録する',
    async (mode) => {
      const callOrder: string[] = [];
      mockAppend.mockImplementation(() =>
        Effect.promise(async () => {
          callOrder.push('append');
          return [];
        }),
      );
      mockRegisterLogs.mockImplementation(() =>
        Effect.sync(() => {
          callOrder.push('registerLogs');
          return NO_REGISTERED_LOGS;
        }),
      );
      mockRegisterPhotos.mockImplementation(() =>
        Effect.sync(() => {
          callOrder.push('registerPhotos');
          return [];
        }),
      );

      await Effect.runPromise(syncLogs(mode));

      expect(callOrder).toEqual(['append', 'registerLogs', 'registerPhotos']);
      expect(mockRegisterPhotos).toHaveBeenCalledWith(
        expect.anything(),
        mode,
        syncRun,
      );
    },
  );

  it('登録したログと写真を、1 つの結果にまとめて返す', async () => {
    const registered = {
      createdWorldJoinLogModelList: [{ id: 'world' }],
      createdPlayerJoinLogModelList: [{ id: 'join' }],
      createdPlayerLeaveLogModelList: [{ id: 'leave' }],
    } as RegisteredLogs;
    const photos = [{ id: 'photo' }] as VRChatPhotoPathModel[];
    mockAppend.mockReturnValue(Effect.succeed([]));
    mockRegisterLogs.mockReturnValue(Effect.succeed(registered));
    mockRegisterPhotos.mockReturnValue(Effect.succeed(photos));

    expect(
      await Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL)),
    ).toEqual({ ...registered, createdVRChatPhotoPathModelList: photos });
  });

  it('並行呼び出しはセマフォで直列化され append→load の順序が崩れない', async () => {
    // append 中に待機を挟む。直列化されていなければ待機中に2件目の append が割り込み、
    // 呼び出し順が [append, append, load, load] になる。
    const callOrder: string[] = [];
    mockAppend.mockImplementation(() =>
      Effect.promise(async () => {
        callOrder.push('append');
        await new Promise((resolve) => setTimeout(resolve, 10));
        return [];
      }),
    );
    mockRegisterLogs.mockImplementation(() =>
      Effect.sync(() => {
        callOrder.push('load');
        return NO_REGISTERED_LOGS;
      }),
    );

    await Promise.all([
      Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL)),
      Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL)),
    ]);

    expect(callOrder).toEqual(['append', 'load', 'append', 'load']);
  });

  describe('進捗ストリームの実行', () => {
    const succeedRegister = () =>
      mockRegisterLogs.mockReturnValue(Effect.succeed(NO_REGISTERED_LOGS));

    it('単独で呼ばれたときは自分の実行を開始してそこへ進捗を送り、成功で completed として終える', async () => {
      mockAppend.mockReturnValue(Effect.succeed([]));
      succeedRegister();

      await Effect.runPromise(syncLogs(LOG_SYNC_MODE.FULL));

      expect(beginInitProgressRun).toHaveBeenCalledWith('sync', {
        syncMode: 'full',
        isFirstLaunch: false,
      });
      expect(mockAppend).toHaveBeenCalledWith(
        expect.anything(),
        'all',
        syncRun,
      );
      expect(mockRegisterLogs).toHaveBeenCalledWith(
        expect.anything(),
        { kind: 'allStored' },
        syncRun,
      );
      expect(syncRun.stage).toHaveBeenCalledWith('log_append', 100);
      expect(syncRun.end).toHaveBeenCalledTimes(1);
      expect(syncRun.end).toHaveBeenCalledWith('completed');
    });

    it('単独で呼ばれて失敗したときは error として終える', async () => {
      mockAppend.mockReturnValue(
        Effect.fail(
          new VRChatLogFileError({ code: 'UNKNOWN', message: 'read failed' }),
        ),
      );

      await Effect.runPromiseExit(syncLogs(LOG_SYNC_MODE.INCREMENTAL));

      expect(beginInitProgressRun).toHaveBeenCalledWith('sync', {
        syncMode: 'incremental',
        isFirstLaunch: false,
      });
      expect(syncRun.end).toHaveBeenCalledTimes(1);
      expect(syncRun.end).toHaveBeenCalledWith('error');
    });

    it('permit を持った呼び出し元からの同期は実行を開始も終了もせず、渡された報告先へ進捗を送る', async () => {
      mockAppend.mockReturnValue(Effect.succeed(RAW_LOG_LINES));
      succeedRegister();
      const caller = createInitProgressRunStub('startup');

      await runWithLogSyncLock((lock) =>
        Effect.runPromise(
          syncLogsHoldingLock(lock, LOG_SYNC_MODE.INCREMENTAL, caller),
        ),
      );

      expect(mockAppend).toHaveBeenCalledTimes(1);
      expect(mockAppend).toHaveBeenCalledWith(
        expect.anything(),
        'sinceLatestWorldJoin',
        caller,
      );
      expect(mockRegisterLogs).toHaveBeenCalledWith(
        expect.anything(),
        {
          kind: 'sinceLatestRecord',
          rawLogLines: RAW_LOG_LINES,
        },
        caller,
      );
      expect(caller.stage).toHaveBeenCalledWith('log_append', 0);
      expect(caller.stage).toHaveBeenCalledWith('log_append', 100);
      expect(beginInitProgressRun).not.toHaveBeenCalled();
    });
  });

  describe('runWithLogSyncLock', () => {
    it('permit を持っている間に呼ばれた syncLogs は、permit が返るまで始まらない', async () => {
      mockAppend.mockReturnValue(Effect.succeed([]));
      mockRegisterLogs.mockReturnValue(Effect.succeed(NO_REGISTERED_LOGS));
      const order: string[] = [];
      let standalone: Promise<unknown> = Promise.resolve();

      await runWithLogSyncLock(async () => {
        order.push('lock:start');
        standalone = Effect.runPromise(
          syncLogs(LOG_SYNC_MODE.INCREMENTAL),
        ).then(() => {
          order.push('standalone:done');
        });
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(beginInitProgressRun).not.toHaveBeenCalled();
        order.push('lock:end');
      });
      await standalone;

      expect(order).toEqual(['lock:start', 'lock:end', 'standalone:done']);
      expect(beginInitProgressRun).toHaveBeenCalledTimes(1);
    });

    it('task の reject をそのまま伝え、permit を返す', async () => {
      const failure = new Error('init failed');
      await expect(
        runWithLogSyncLock(() => Promise.reject(failure)),
      ).rejects.toBe(failure);

      mockAppend.mockReturnValue(Effect.succeed([]));
      mockRegisterLogs.mockReturnValue(Effect.succeed(NO_REGISTERED_LOGS));
      await Effect.runPromise(syncLogs(LOG_SYNC_MODE.INCREMENTAL));
      expect(mockAppend).toHaveBeenCalledTimes(1);
    });
  });
});
