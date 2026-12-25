import type { Dirent } from 'node:fs';
import { promises as fs } from 'node:fs';

import { Cause, Effect, Exit, Option } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../../lib/host';
import { createTestHost } from '../../../lib/host/testHost';
import type { ImportBackupMetadata } from './backupService';
import { backupService, getBackupErrorMessage } from './backupService';

// モックの設定
vi.mock('node:fs', () => ({
  promises: {
    access: vi.fn(),
    readdir: vi.fn(),
    readFile: vi.fn(),
  },
}));

// サービスがユーザーデータとして読むディレクトリをテスト用に差し替える
registerHost(createTestHost({ paths: { userData: '/mocked/userData' } }));

describe('backupService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getBackupHistory', () => {
    it('バックアップディレクトリが存在しない場合は空配列を返す', async () => {
      vi.mocked(fs.access).mockRejectedValue(
        Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
      );

      const value = await Effect.runPromise(backupService.getBackupHistory());
      expect(value).toEqual([]);
    });

    it('バックアップディレクトリの存在確認が権限エラーなら BackupHistoryReadFailed を返す', async () => {
      vi.mocked(fs.access).mockRejectedValue(
        Object.assign(new Error('EACCES'), { code: 'EACCES' }),
      );

      const exit = await Effect.runPromiseExit(
        backupService.getBackupHistory(),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value._tag).toBe('BackupHistoryReadFailed');
          expect(getBackupErrorMessage(failOpt.value)).toContain('EACCES');
        }
      }
      expect(fs.readdir).not.toHaveBeenCalled();
    });

    it('バックアップ履歴を取得できる', async () => {
      vi.mocked(fs.access).mockResolvedValue(undefined);
      vi.mocked(fs.readdir).mockResolvedValue([
        {
          name: 'vrchat-albums-export_2023-12-01_14-30-45',
          isDirectory: () => true,
          isFile: () => false,
          isBlockDevice: () => false,
          isCharacterDevice: () => false,
          isFIFO: () => false,
          isSocket: () => false,
          isSymbolicLink: () => false,
          path: '',
          parentPath: '',
        } as unknown as Dirent<NonSharedBuffer>,
        {
          name: 'vrchat-albums-export_2023-12-02_10-20-30',
          isDirectory: () => true,
          isFile: () => false,
          isBlockDevice: () => false,
          isCharacterDevice: () => false,
          isFIFO: () => false,
          isSocket: () => false,
          isSymbolicLink: () => false,
          path: '',
          parentPath: '',
        } as unknown as Dirent<NonSharedBuffer>,
        {
          name: 'not-a-backup',
          isDirectory: () => true,
          isFile: () => false,
          isBlockDevice: () => false,
          isCharacterDevice: () => false,
          isFIFO: () => false,
          isSocket: () => false,
          isSymbolicLink: () => false,
          path: '',
          parentPath: '',
        } as unknown as Dirent<NonSharedBuffer>,
      ] as Dirent<NonSharedBuffer>[]);

      const metadata1: ImportBackupMetadata = {
        id: 'backup_20231201_143045',
        backupTimestamp: new Date('2023-12-01T14:30:45'),
        exportFolderPath: 'vrchat-albums-export_2023-12-01_14-30-45',
        sourceFiles: [],
        status: 'completed',
        importTimestamp: new Date('2023-12-01T14:30:45'),
        totalLogLines: 100,
        exportedFiles: [],
      };

      const metadata2: ImportBackupMetadata = {
        id: 'backup_20231202_102030',
        backupTimestamp: new Date('2023-12-02T10:20:30'),
        exportFolderPath: 'vrchat-albums-export_2023-12-02_10-20-30',
        sourceFiles: [],
        status: 'rolled_back',
        importTimestamp: new Date('2023-12-02T10:20:30'),
        totalLogLines: 200,
        exportedFiles: [],
      };

      vi.mocked(fs.readFile)
        .mockResolvedValueOnce(JSON.stringify(metadata1))
        .mockResolvedValueOnce(JSON.stringify(metadata2));

      const value = await Effect.runPromise(backupService.getBackupHistory());

      expect(value).toHaveLength(2);
      // 降順ソート（新しいものが先頭）
      expect(value[0].id).toBe('backup_20231202_102030');
      expect(value[1].id).toBe('backup_20231201_143045');
    });

    it('メタデータ読み込みに失敗したバックアップはスキップする', async () => {
      vi.mocked(fs.access).mockResolvedValue(undefined);
      vi.mocked(fs.readdir).mockResolvedValue([
        {
          name: 'vrchat-albums-export_2023-12-01_14-30-45',
          isDirectory: () => true,
          isFile: () => false,
          isBlockDevice: () => false,
          isCharacterDevice: () => false,
          isFIFO: () => false,
          isSocket: () => false,
          isSymbolicLink: () => false,
          path: '',
          parentPath: '',
        } as unknown as Dirent<NonSharedBuffer>,
      ] as Dirent<NonSharedBuffer>[]);

      vi.mocked(fs.readFile).mockRejectedValue(new Error('File not found'));

      const value = await Effect.runPromise(backupService.getBackupHistory());
      expect(value).toEqual([]);
    });
  });

  describe('getBackup', () => {
    it('指定されたIDのバックアップを取得できる', async () => {
      const targetId = 'backup_20231201_143045';
      const metadata: ImportBackupMetadata = {
        id: targetId,
        backupTimestamp: new Date('2023-12-01T14:30:45'),
        exportFolderPath: 'vrchat-albums-export_2023-12-01_14-30-45',
        sourceFiles: [],
        status: 'completed',
        importTimestamp: new Date('2023-12-01T14:30:45'),
        totalLogLines: 100,
        exportedFiles: [],
      };

      // getBackupHistoryのモック設定
      vi.mocked(fs.access).mockResolvedValue(undefined);
      vi.mocked(fs.readdir).mockResolvedValue([
        {
          name: 'vrchat-albums-export_2023-12-01_14-30-45',
          isDirectory: () => true,
          isFile: () => false,
          isBlockDevice: () => false,
          isCharacterDevice: () => false,
          isFIFO: () => false,
          isSocket: () => false,
          isSymbolicLink: () => false,
          path: '',
          parentPath: '',
        } as unknown as Dirent<NonSharedBuffer>,
      ] as Dirent<NonSharedBuffer>[]);
      vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify(metadata));

      const value = await Effect.runPromise(backupService.getBackup(targetId));
      expect(value.id).toBe(targetId);
    });

    it('バックアップが見つからない場合はエラーを返す', async () => {
      vi.mocked(fs.access).mockResolvedValue(undefined);
      vi.mocked(fs.readdir).mockResolvedValue([]);

      const exit = await Effect.runPromiseExit(
        backupService.getBackup('non-existent-id'),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value._tag).toBe('BackupNotFound');
          expect(getBackupErrorMessage(failOpt.value)).toContain(
            'バックアップが見つかりません',
          );
        }
      }
    });
  });
});
