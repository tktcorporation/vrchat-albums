import * as nodeFs from 'node:fs';
import * as nodeFsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { logger } from '../../lib/logger';
import { importService } from '../vrchatLog/importService/importService';
import * as migrationService from './service';

vi.mock('../../lib/logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../vrchatWorldJoinLog/service', () => ({
  findVRChatWorldJoinLogList: vi.fn().mockResolvedValue([]),
}));

vi.mock('../vrchatLog/importService/importService', () => ({
  importService: {
    importLogStoreFiles: vi.fn(),
  },
  getImportErrorMessage: vi.fn((error: { type: string }) => {
    // テスト用の簡易実装
    if (error.type === 'DB_SYNC_FAILED') {
      return error.type;
    }
    return error.type;
  }),
}));

describe('migration service integration', () => {
  let testDir: string;
  let mockCurrentAppPath: string;
  let mockOldAppPath: string;

  /** 指定した名前で終わるパスの存在確認だけを EACCES で失敗させる */
  const denyAccessTo = (basename: string) => {
    const originalAccess = nodeFs.promises.access.bind(nodeFs.promises);
    vi.spyOn(nodeFs.promises, 'access').mockImplementation(
      async (target, mode) => {
        if (String(target).endsWith(basename)) {
          throw Object.assign(new Error('permission denied'), {
            code: 'EACCES',
          });
        }
        return originalAccess(target, mode);
      },
    );
  };

  beforeEach(async () => {
    // Clear migration cache before each test
    migrationService.clearMigrationCache();

    // Create temporary test directories
    testDir = path.join(tmpdir(), `migration-test-${Date.now()}`);
    mockOldAppPath = path.join(testDir, 'vrchat-photo-journey');
    mockCurrentAppPath = path.join(testDir, 'vrchat-albums');

    await nodeFsPromises.mkdir(mockOldAppPath, { recursive: true });
    await nodeFsPromises.mkdir(mockCurrentAppPath, { recursive: true });

    registerHost(createTestHost({ paths: { userData: mockCurrentAppPath } }));
  });

  afterEach(async () => {
    // Clean up test directories
    await nodeFsPromises.rm(testDir, { recursive: true, force: true });
    vi.clearAllMocks();
    vi.restoreAllMocks();
    registerHost(createTestHost());
  });

  describe('isMigrationNeeded', () => {
    it('should return false if old app directory does not exist', async () => {
      // Remove the old app directory
      await nodeFsPromises.rm(mockOldAppPath, { recursive: true, force: true });

      const value = await Effect.runPromise(
        migrationService.isMigrationNeeded(),
      );
      expect(value).toBe(false);
    });

    it('should return false if migration marker already exists', async () => {
      // Create migration marker
      const markerPath = path.join(mockCurrentAppPath, '.migration-completed');
      await nodeFsPromises.writeFile(markerPath, '{}');

      const value = await Effect.runPromise(
        migrationService.isMigrationNeeded(),
      );
      expect(value).toBe(false);
    });

    it('should not re-migrate when the marker check fails with a permission error', async () => {
      denyAccessTo('.migration-completed');

      const value = await Effect.runPromise(
        migrationService.isMigrationNeeded(),
      );

      expect(value).toBe(false);
      expect(logger.error).toHaveBeenCalled();
    });

    it('should return true if migration is needed', async () => {
      const value = await Effect.runPromise(
        migrationService.isMigrationNeeded(),
      );
      expect(value).toBe(true);
    });

    it('should detect old app with alternate directory name (VRChatPhotoJourney)', async () => {
      // Remove the default old app directory
      await nodeFsPromises.rm(mockOldAppPath, { recursive: true, force: true });

      // Create alternate directory name
      const alternateOldAppPath = path.join(testDir, 'VRChatPhotoJourney');
      await nodeFsPromises.mkdir(alternateOldAppPath, { recursive: true });

      const value = await Effect.runPromise(
        migrationService.isMigrationNeeded(),
      );
      expect(value).toBe(true);
    });
  });

  describe('performMigration', () => {
    it('should successfully migrate all data when all files exist', async () => {
      // Create test files in old app directory
      await nodeFsPromises.writeFile(
        path.join(mockOldAppPath, 'config.json'),
        '{"key": "value"}',
      );

      const logStorePath = path.join(mockOldAppPath, 'logStore');
      await nodeFsPromises.mkdir(logStorePath, { recursive: true });
      await nodeFsPromises.writeFile(
        path.join(logStorePath, 'logStore-2024-01.txt'),
        '2024-01-15T10:00:00.000000+09:00\tlog content',
      );

      // Mock successful import
      vi.mocked(importService['importLogStoreFiles']).mockReturnValue(
        Effect.succeed({
          success: true,
          metadata: {
            id: 'backup-123',
            backupTimestamp: new Date(),
            exportFolderPath: '/path/to/export',
            sourceFiles: [],
            status: 'completed' as const,
            importTimestamp: new Date(),
            totalLogLines: 1,
            exportedFiles: [],
          },
          importedData: {
            totalLines: 1,
            processedFiles: [path.join(logStorePath, 'logStore-2024-01.txt')],
          },
        }),
      );

      const value = await Effect.runPromise(
        migrationService.performMigration(),
      );

      expect(value).toEqual({
        migrated: true,
        details: {
          database: false, // No longer migrating database
          logStore: true,
          settings: true,
        },
        errors: [],
      });

      // Verify importService was called
      expect(importService['importLogStoreFiles']).toHaveBeenCalledWith([
        logStorePath,
      ]);

      // Verify settings were copied
      expect(
        nodeFs.existsSync(path.join(mockCurrentAppPath, 'config.json')),
      ).toBe(true);
    });

    it('should report a logStore permission error instead of skipping it', async () => {
      await nodeFsPromises.mkdir(path.join(mockOldAppPath, 'logStore'), {
        recursive: true,
      });
      denyAccessTo('logStore');

      const value = await Effect.runPromise(
        migrationService.performMigration(),
      );

      expect(value.details.logStore).toBe(false);
      expect(value.errors).toHaveLength(1);
      expect(value.errors[0]).toContain('LogStore access failed');
      expect(importService['importLogStoreFiles']).not.toHaveBeenCalled();
    });

    it('should not write the migration marker when the logStore check fails, so the next launch retries', async () => {
      await nodeFsPromises.writeFile(
        path.join(mockOldAppPath, 'config.json'),
        '{"key": "value"}',
      );
      await nodeFsPromises.mkdir(path.join(mockOldAppPath, 'logStore'), {
        recursive: true,
      });
      denyAccessTo('logStore');

      const value = await Effect.runPromise(
        migrationService.performMigration(),
      );

      expect(value.details.settings).toBe(true);
      expect(value.migrated).toBe(false);
      expect(
        nodeFs.existsSync(
          path.join(mockCurrentAppPath, '.migration-completed'),
        ),
      ).toBe(false);

      migrationService.clearMigrationCache();
      const needed = await Effect.runPromise(
        migrationService.isMigrationNeeded(),
      );
      expect(needed).toBe(true);
    });

    it('should handle partial migration when some files are missing', async () => {
      // Only create settings file (no logStore)
      await nodeFsPromises.writeFile(
        path.join(mockOldAppPath, 'config.json'),
        '{"key": "value"}',
      );

      const value = await Effect.runPromise(
        migrationService.performMigration(),
      );

      expect(value).toEqual({
        migrated: true,
        details: {
          database: false,
          logStore: false,
          settings: true,
        },
        errors: [],
      });
    });

    it('should create migration marker on successful migration', async () => {
      // Create at least one file to migrate
      await nodeFsPromises.writeFile(
        path.join(mockOldAppPath, 'config.json'),
        '{"key": "value"}',
      );

      await Effect.runPromise(migrationService.performMigration());

      const markerPath = path.join(mockCurrentAppPath, '.migration-completed');
      expect(nodeFs.existsSync(markerPath)).toBe(true);

      const markerContent = await nodeFsPromises.readFile(markerPath, 'utf8');
      const marker = JSON.parse(markerContent);
      expect(marker.fromApp).toBe('vrchat-photo-journey');
      expect(marker.toApp).toBe('VRChatAlbums');
    });

    it('should handle import errors gracefully', async () => {
      // Create logStore directory
      const logStorePath = path.join(mockOldAppPath, 'logStore');
      await nodeFsPromises.mkdir(logStorePath, { recursive: true });
      await nodeFsPromises.writeFile(
        path.join(logStorePath, 'logStore-2024-01.txt'),
        'log content',
      );

      // Mock import failure with specific ImportError type
      const { ImportPreparationFailed } =
        await import('../vrchatLog/importService/errors');
      vi.mocked(importService['importLogStoreFiles']).mockReturnValue(
        Effect.fail(new ImportPreparationFailed({ message: 'Import failed' })),
      );

      const migrationResult = await Effect.runPromise(
        migrationService.performMigration(),
      );
      expect(migrationResult.errors).toContain(
        'LogStore import failed: ImportPreparationFailed',
      );
      expect(migrationResult.details.logStore).toBe(false);
      // 次の起動で、もう一度移行を案内する
      expect(
        nodeFs.existsSync(
          path.join(mockCurrentAppPath, '.migration-completed'),
        ),
      ).toBe(false);
    });

    it('移すログが無くても移行を終わらせ、次の起動で案内しない', async () => {
      await nodeFsPromises.mkdir(path.join(mockOldAppPath, 'logStore'), {
        recursive: true,
      });
      await nodeFsPromises.writeFile(
        path.join(mockOldAppPath, 'config.json'),
        '{}',
      );
      const { ImportNoFilesFound } =
        await import('../vrchatLog/importService/errors');
      vi.mocked(importService['importLogStoreFiles']).mockReturnValue(
        Effect.fail(new ImportNoFilesFound({ paths: [] })),
      );

      const migrationResult = await Effect.runPromise(
        migrationService.performMigration(),
      );

      expect(migrationResult.errors).toEqual([]);
      expect(
        nodeFs.existsSync(
          path.join(mockCurrentAppPath, '.migration-completed'),
        ),
      ).toBe(true);
    });

    it('should use importService for logStore migration', async () => {
      // Create logStore with nested structure
      const logStorePath = path.join(mockOldAppPath, 'logStore');
      const nestedPath = path.join(logStorePath, '2024-01');
      await nodeFsPromises.mkdir(nestedPath, { recursive: true });
      await nodeFsPromises.writeFile(
        path.join(nestedPath, 'logStore-2024-01.txt'),
        '2024-01-15T10:00:00.000000+09:00\tlog content',
      );

      // Mock successful import
      vi.mocked(importService['importLogStoreFiles']).mockReturnValue(
        Effect.succeed({
          success: true,
          metadata: {
            id: 'backup-123',
            backupTimestamp: new Date(),
            exportFolderPath: '/path/to/export',
            sourceFiles: [],
            status: 'completed' as const,
            importTimestamp: new Date(),
            totalLogLines: 1,
            exportedFiles: [],
          },
          importedData: {
            totalLines: 1,
            processedFiles: [path.join(nestedPath, 'logStore-2024-01.txt')],
          },
        }),
      );

      const value = await Effect.runPromise(
        migrationService.performMigration(),
      );

      expect(value.details.logStore).toBe(true);

      // Verify importService was called with the logStore directory
      expect(importService['importLogStoreFiles']).toHaveBeenCalledWith([
        logStorePath,
      ]);
    });
  });

  describe('performMigrationIfNeeded', () => {
    it('should perform migration when needed', async () => {
      // Create test files
      await nodeFsPromises.writeFile(
        path.join(mockOldAppPath, 'config.json'),
        '{"key": "value"}',
      );

      // Mock successful import
      vi.mocked(importService['importLogStoreFiles']).mockReturnValue(
        Effect.succeed({
          success: true,
          metadata: {
            id: 'backup-123',
            backupTimestamp: new Date(),
            exportFolderPath: '/path/to/export',
            sourceFiles: [],
            status: 'completed' as const,
            importTimestamp: new Date(),
            totalLogLines: 0,
            exportedFiles: [],
          },
          importedData: {
            totalLines: 0,
            processedFiles: [],
          },
        }),
      );

      await Effect.runPromise(migrationService.performMigrationIfNeeded());

      // Verify migration marker was created
      const markerPath = path.join(mockCurrentAppPath, '.migration-completed');
      expect(nodeFs.existsSync(markerPath)).toBe(true);
    });

    it('should skip migration when not needed', async () => {
      // Create migration marker
      const markerPath = path.join(mockCurrentAppPath, '.migration-completed');
      await nodeFsPromises.writeFile(markerPath, '{}');

      await Effect.runPromise(migrationService.performMigrationIfNeeded());

      // Verify importService was not called
      expect(importService['importLogStoreFiles']).not.toHaveBeenCalled();
    });

    it('should continue app startup even if migration fails', async () => {
      // Create test files
      const logStorePath = path.join(mockOldAppPath, 'logStore');
      await nodeFsPromises.mkdir(logStorePath, { recursive: true });

      // Mock import failure with specific ImportError type
      const { ImportPreparationFailed } =
        await import('../vrchatLog/importService/errors');
      vi.mocked(importService['importLogStoreFiles']).mockReturnValue(
        Effect.fail(
          new ImportPreparationFailed({ message: 'Critical failure' }),
        ),
      );

      // Should succeed (Result type with void value)
      await Effect.runPromise(migrationService.performMigrationIfNeeded());

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Migration completed with errors'),
        expect.objectContaining({ errors: expect.any(Array) }),
      );
      expect(logger.info).not.toHaveBeenCalledWith(
        'Migration completed successfully',
        expect.anything(),
      );
    });
  });
});
