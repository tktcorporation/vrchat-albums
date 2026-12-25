import { EventEmitter } from 'node:events';

import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TERMS_VERSION } from '../../../src/v2/constants/terms/version';
import type { SettingStore } from '../settingStore';
import { getSettingStore } from '../settingStore';
import { VRChatLogFileError } from '../vrchatLog/error';
import { logSyncRouter } from './logSyncController';
import { LOG_SYNC_MODE } from './mode';
import { syncLogs } from './service';

vi.mock('../../lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock('../settingStore', () => ({
  getSettingStore: vi.fn(),
}));

vi.mock('./service', () => ({
  LOG_SYNC_MODE: {
    FULL: 'FULL',
    INCREMENTAL: 'INCREMENTAL',
  },
  syncLogs: vi.fn(),
}));

const storeOf = (accepted: boolean, version: string): SettingStore =>
  ({
    getTermsAccepted: () => accepted,
    getTermsVersion: () => version,
  }) as unknown as SettingStore;

const callSyncLogs = () =>
  logSyncRouter()
    .createCaller({ eventEmitter: new EventEmitter() })
    .syncLogs({ mode: LOG_SYNC_MODE.INCREMENTAL });

describe('logSyncController.syncLogs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(syncLogs).mockReturnValue(
      Effect.succeed({
        createdWorldJoinLogModelList: [],
        createdPlayerJoinLogModelList: [],
        createdPlayerLeaveLogModelList: [],
        createdVRChatPhotoPathModelList: [],
        unreadableLogFiles: [
          { path: '/logStore/logStore-2024-05.txt', yearMonth: '2024-05' },
        ],
      }) as unknown as ReturnType<typeof syncLogs>,
    );
  });

  it('現在の版の利用規約に同意済みなら同期し、読めなかったログを返す', async () => {
    vi.mocked(getSettingStore).mockReturnValue(storeOf(true, TERMS_VERSION));

    await expect(callSyncLogs()).resolves.toEqual({
      unreadableLogFiles: [
        { path: '/logStore/logStore-2024-05.txt', yearMonth: '2024-05' },
      ],
    });
    expect(syncLogs).toHaveBeenCalledWith(LOG_SYNC_MODE.INCREMENTAL);
  });

  it.each([
    ['LOG_FILE_DIR_NOT_FOUND', '設定でフォルダの場所を確認してください'],
    ['LOG_FILES_NOT_FOUND', 'VRChatを一度起動するか'],
    ['UNKNOWN', 'ログ同期中にエラーが発生しました'],
  ] as const)(
    '同期が %s で失敗したら、「%s」と伝える',
    async (code, message) => {
      vi.mocked(getSettingStore).mockReturnValue(storeOf(true, TERMS_VERSION));
      vi.mocked(syncLogs).mockReturnValue(
        Effect.fail(new VRChatLogFileError(code)),
      );

      await expect(callSyncLogs()).rejects.toThrow(message);
    },
  );

  it('利用規約に未同意なら同期せずに拒む', async () => {
    vi.mocked(getSettingStore).mockReturnValue(storeOf(false, TERMS_VERSION));

    await expect(callSyncLogs()).rejects.toThrow(
      '利用規約に同意してから操作してください',
    );
    expect(syncLogs).not.toHaveBeenCalled();
  });

  it('古い版の規約にしか同意していなければ同期せずに拒む', async () => {
    vi.mocked(getSettingStore).mockReturnValue(storeOf(true, '0.0'));

    await expect(callSyncLogs()).rejects.toThrow(
      '利用規約に同意してから操作してください',
    );
    expect(syncLogs).not.toHaveBeenCalled();
  });
});
