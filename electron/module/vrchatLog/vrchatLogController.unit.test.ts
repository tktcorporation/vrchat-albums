import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';

// テスト用のユーザーデータディレクトリを設定
const testUserDataDir = path.join(
  os.tmpdir(),
  `vrchat-albums-test-${uuidv7()}`,
);

// サービスがユーザーデータとして読むディレクトリをテスト用に差し替える
registerHost(createTestHost({ paths: { userData: testUserDataDir } }));

// 規約の同意を要する手続きを呼ぶため、実ストアの読み書きはそのままに、同意状態だけをテストから切り替える。
// version が null なら現在の版に同意済みと報告する
const termsConsent = vi.hoisted(() => ({
  accepted: true,
  version: null as string | null,
}));
vi.mock('../settingStore', async (importOriginal) => {
  const actual = await importOriginal<typeof SettingStoreModule>();
  const { TERMS_VERSION } =
    await import('../../../src/v2/constants/terms/version');
  return {
    ...actual,
    getSettingStore: () => ({
      ...actual.getSettingStore(),
      getTermsAccepted: () => termsConsent.accepted,
      getTermsVersion: () => termsConsent.version ?? TERMS_VERSION,
    }),
  };
});

import { eventEmitter } from '../../trpc';
// モック後にインポート
import type * as SettingStoreModule from '../settingStore';
import { initSettingStore } from '../settingStore';
import { rollbackService } from './backupService/rollbackService';
import { importService } from './importService/importService';
import { vrchatLogRouter } from './vrchatLogController';

describe('vrchatLogController unit tests - Import and Rollback', () => {
  let router: ReturnType<typeof vrchatLogRouter>;
  let caller: ReturnType<ReturnType<typeof vrchatLogRouter>['createCaller']>;

  beforeEach(async () => {
    termsConsent.accepted = true;
    termsConsent.version = null;

    // 設定ストアとルーター初期化
    initSettingStore();
    router = vrchatLogRouter();
    caller = router.createCaller({ eventEmitter });

    // イベントエミッターのリスナーをクリア
    eventEmitter.removeAllListeners();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    // テスト用ディレクトリをクリーンアップ
    await fs.rm(testUserDataDir, { recursive: true, force: true });
  });

  describe('Import フロー', () => {
    it('無効なファイルのインポートはエラーになる', async () => {
      await expect(
        caller.importLogStoreFiles({ filePaths: ['/non/existent/file.txt'] }),
      ).rejects.toThrow(
        'インポート対象のlogStoreファイルが見つかりませんでした',
      );
    });
  });

  describe('バックアップ履歴', () => {
    it('バックアップ履歴を取得できる', async () => {
      // バックアップ履歴の取得
      const historyResult = await caller.getImportBackupHistory();

      // 初期状態では空であることを確認
      expect(historyResult).toEqual([]);
    });
  });

  describe('ロールバック', () => {
    it('存在しないバックアップへのロールバックはエラーになる', async () => {
      await expect(
        caller.rollbackToBackup({ backupId: 'non-existent-backup-id' }),
      ).rejects.toThrow('バックアップが見つかりません');
    });
  });

  describe('利用規約への同意', () => {
    it('利用規約に未同意ならインポートせずに拒む', async () => {
      termsConsent.accepted = false;
      const importSpy = vi.spyOn(importService, 'importLogStoreFiles');

      await expect(
        caller.importLogStoreFiles({ filePaths: ['/any/logStore.txt'] }),
      ).rejects.toThrow('利用規約に同意してから操作してください');
      expect(importSpy).not.toHaveBeenCalled();
    });

    it('古い版の規約にしか同意していなければインポートせずに拒む', async () => {
      termsConsent.version = '0.0';
      const importSpy = vi.spyOn(importService, 'importLogStoreFiles');

      await expect(
        caller.importLogStoreFiles({ filePaths: ['/any/logStore.txt'] }),
      ).rejects.toThrow('利用規約に同意してから操作してください');
      expect(importSpy).not.toHaveBeenCalled();
    });

    it('利用規約に未同意ならロールバックせずに拒む', async () => {
      termsConsent.accepted = false;
      const rollbackSpy = vi.spyOn(rollbackService, 'rollbackToBackup');

      await expect(
        caller.rollbackToBackup({ backupId: 'any-backup-id' }),
      ).rejects.toThrow('利用規約に同意してから操作してください');
      expect(rollbackSpy).not.toHaveBeenCalled();
    });

    it('古い版の規約にしか同意していなければロールバックせずに拒む', async () => {
      termsConsent.version = '0.0';
      const rollbackSpy = vi.spyOn(rollbackService, 'rollbackToBackup');

      await expect(
        caller.rollbackToBackup({ backupId: 'any-backup-id' }),
      ).rejects.toThrow('利用規約に同意してから操作してください');
      expect(rollbackSpy).not.toHaveBeenCalled();
    });
  });
});
