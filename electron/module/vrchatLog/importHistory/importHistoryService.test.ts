import type { Dirent } from 'node:fs';
import { promises as fs } from 'node:fs';

import { Cause, Effect, Exit, Option } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../../lib/host';
import { createTestHost } from '../../../lib/host/testHost';
import type { ImportMetadata } from './importHistoryService';
import {
  importHistoryService,
  getImportHistoryErrorMessage,
} from './importHistoryService';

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

describe('importHistoryService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getHistory', () => {
    it('履歴のフォルダが存在しない場合は空配列を返す', async () => {
      vi.mocked(fs.access).mockRejectedValue(
        Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
      );

      const value = await Effect.runPromise(importHistoryService.getHistory());
      expect(value).toEqual([]);
    });

    it('履歴のフォルダの存在確認が権限エラーなら ImportHistoryReadFailed を返す', async () => {
      vi.mocked(fs.access).mockRejectedValue(
        Object.assign(new Error('EACCES'), { code: 'EACCES' }),
      );

      const exit = await Effect.runPromiseExit(
        importHistoryService.getHistory(),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value._tag).toBe('ImportHistoryReadFailed');
          expect(getImportHistoryErrorMessage(failOpt.value)).toContain(
            'EACCES',
          );
        }
      }
      expect(fs.readdir).not.toHaveBeenCalled();
    });

    it('取り込みの履歴を取得できる', async () => {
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

      const metadata1: ImportMetadata = {
        id: 'backup_20231201_143045',
        backupTimestamp: new Date('2023-12-01T14:30:45'),
        exportFolderPath: 'vrchat-albums-export_2023-12-01_14-30-45',
        sourceFiles: [],
        status: 'completed',
        importTimestamp: new Date('2023-12-01T14:30:45'),
        totalLogLines: 100,
        exportedFiles: [],
      };

      const metadata2: ImportMetadata = {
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
        .mockResolvedValueOnce(JSON.stringify(metadata2))
        .mockRejectedValue(
          Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
        );

      const value = await Effect.runPromise(importHistoryService.getHistory());

      expect(value).toHaveLength(2);
      // 降順ソート（新しいものが先頭）
      expect(value[0].id).toBe('backup_20231202_102030');
      expect(value[1].id).toBe('backup_20231201_143045');
    });

    it('メタデータを読めない取り込みはスキップする', async () => {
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

      const value = await Effect.runPromise(importHistoryService.getHistory());
      expect(value).toEqual([]);
    });
  });

  describe('getImport', () => {
    it('指定された ID の取り込みを取得できる', async () => {
      const targetId = 'backup_20231201_143045';
      const metadata: ImportMetadata = {
        id: targetId,
        backupTimestamp: new Date('2023-12-01T14:30:45'),
        exportFolderPath: 'vrchat-albums-export_2023-12-01_14-30-45',
        sourceFiles: [],
        status: 'completed',
        importTimestamp: new Date('2023-12-01T14:30:45'),
        totalLogLines: 100,
        exportedFiles: [],
      };

      // getHistoryのモック設定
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

      const value = await Effect.runPromise(
        importHistoryService.getImport(targetId),
      );
      expect(value.id).toBe(targetId);
    });

    it('取り込みが見つからない場合はエラーを返す', async () => {
      vi.mocked(fs.access).mockResolvedValue(undefined);
      vi.mocked(fs.readdir).mockResolvedValue([]);

      const exit = await Effect.runPromiseExit(
        importHistoryService.getImport('non-existent-id'),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failOpt = Cause.findErrorOption(exit.cause);
        expect(Option.isSome(failOpt)).toBe(true);
        if (Option.isSome(failOpt)) {
          expect(failOpt.value._tag).toBe('ImportNotFound');
          expect(getImportHistoryErrorMessage(failOpt.value)).toContain(
            '取り込みの履歴が見つかりません',
          );
        }
      }
    });
  });
});
