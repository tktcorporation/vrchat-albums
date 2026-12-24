import type { Dirent } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

type NodeDirent = Dirent;

import { Effect, Result } from 'effect';
import { match, P } from 'ts-pattern';

import { getDBQueue } from '../../../lib/dbQueue';
import { toError } from '../../../lib/errorMapping';
import { logger } from '../../../lib/logger';
import { pathExistsAsync } from '../../../lib/pathExists';
import { pushAll } from '../../../lib/pushAll';
import {
  findUnregistered,
  insertLogInfos,
  toLogRecordKey,
} from '../../logInfo/logRecords';
import {
  LOG_SYNC_MODE,
  syncLogsHoldingLock,
  withLogSyncLock,
} from '../../logSync/service';
import {
  backupService,
  getBackupErrorMessage,
  type ImportBackupMetadata,
} from '../backupService/backupService';
import {
  appendLoglinesToFile,
  findUnstoredLines,
} from '../fileHandlers/logStorageManager';
import { castToVRChatLogLine, type VRChatLogLine } from '../model';
import { convertLogLinesToWorldAndPlayerJoinLogInfos } from '../parsers';
import {
  ImportBackupFailed,
  ImportFileAccessFailed,
  ImportNoFilesFound,
  type ImportServiceError,
} from './errors';

/**
 * ImportServiceError からユーザー向けメッセージを取得
 */
export const getImportErrorMessage = (error: ImportServiceError): string =>
  match(error)
    .with(
      { _tag: 'ImportNoFilesFound' },
      () => 'インポート対象のlogStoreファイルが見つかりませんでした',
    )
    .with(
      { _tag: 'ImportBackupFailed' },
      (e) => `バックアップに失敗しました: ${e.message}`,
    )
    .with(
      { _tag: 'ImportFileAccessFailed' },
      (e) => `ファイルにアクセスできません: ${e.path} (${e.message})`,
    )
    .exhaustive();

/**
 * インポート結果
 */
export interface ImportResult {
  success: boolean;
  backup: ImportBackupMetadata;
  importedData: {
    totalLines: number;
    processedFiles: string[];
  };
}

/**
 * インポートサービス
 * logStoreファイルを既存のlogStore階層に統合し、DBに反映
 *
 * @see docs/app-event-export-import.md - エクスポート/インポート仕様
 * @see BackupService - バックアップ作成
 * @see RollbackService - ロールバック処理
 */
export class ImportService {
  /**
   * logStoreファイルまたはディレクトリをインポート
   *
   * logStore への追記と DB への登録しかしないので、今ある記録は変わらない。途中で失敗したり落ちたりしても、
   * 履歴の「元に戻す」で、足した分だけを取り除ける。
   */
  importLogStoreFiles(
    paths: string[],
  ): Effect.Effect<ImportResult, ImportServiceError> {
    return Effect.gen({ self: this }, function* () {
      logger.info(`Starting import process for ${paths.length} paths`);

      const importedData = yield* this.readLogStoreFiles(paths);
      const backup = yield* this.storeLogLines(paths, importedData.logLines);

      const { logLines, processedFiles } = importedData;
      logger.info(
        `Import completed successfully: ${logLines.length} lines from ${processedFiles.length} files`,
      );
      return {
        success: true,
        backup,
        importedData: { totalLines: logLines.length, processedFiles },
      };
    });
  }

  /** 取り込み元のファイルをすべて読む。ここで失敗すれば、何も変えずに終わる */
  private readLogStoreFiles(
    paths: string[],
  ): Effect.Effect<
    { logLines: VRChatLogLine[]; processedFiles: string[] },
    ImportServiceError
  > {
    return Effect.gen({ self: this }, function* () {
      const filePaths = yield* Effect.tryPromise({
        try: () => this.collectLogStoreFiles(paths),
        catch: (e): ImportServiceError =>
          match(e)
            .with(P.instanceOf(ImportFileAccessFailed), (accessError) => {
              return accessError;
            })
            .otherwise((unexpected) => {
              // Unexpected errors should propagate
              throw unexpected;
            }),
      });
      if (filePaths.length === 0) {
        return yield* Effect.fail(new ImportNoFilesFound({ paths }));
      }

      const logLines: VRChatLogLine[] = [];
      for (const filePath of filePaths) {
        const content = yield* Effect.tryPromise({
          try: () => fs.readFile(filePath, 'utf8'),
          catch: (cause) =>
            new ImportFileAccessFailed({
              path: filePath,
              message: toError(cause).message,
              cause,
            }),
        });
        pushAll(
          logLines,
          content
            .split('\n')
            .map((line) => castToVRChatLogLine(line.trim()))
            .filter((line) => line !== ''),
        );
      }
      return { logLines, processedFiles: filePaths };
    });
  }

  /** 読んだ行を logStore と DB に足す。何が増えるかを先に保存する */
  private storeLogLines(
    sourceFiles: string[],
    logLines: VRChatLogLine[],
  ): Effect.Effect<ImportBackupMetadata, ImportServiceError> {
    return withLogSyncLock((lock) =>
      Effect.gen(function* () {
        // 取り込む記録の方が新しいと、次の差分同期は、まだ読んでいない VRChat のログを読み飛ばす。
        // VRChat のログが無い PC への取り込みもあるので、同期の失敗では止めない
        const syncResult = yield* Effect.result(
          syncLogsHoldingLock(lock, LOG_SYNC_MODE.INCREMENTAL),
        );
        if (Result.isFailure(syncResult)) {
          logger.warn(
            `Log sync before import failed: ${syncResult.failure.message}`,
          );
        }

        const { logInfos } =
          convertLogLinesToWorldAndPlayerJoinLogInfos(logLines);
        const backup = yield* backupService
          .createBackup({
            sourceFiles,
            journal: {
              version: 1,
              addedLines: Object.fromEntries(
                [...(yield* findUnstoredLines(logLines))].map(
                  ([yearMonth, lines]) => [yearMonth, [...lines]],
                ),
              ),
              addedRecords: findUnregistered(logInfos.map(toLogRecordKey)),
            },
          })
          .pipe(
            Effect.mapError(
              (error) =>
                new ImportBackupFailed({
                  message: getBackupErrorMessage(error),
                }),
            ),
          );

        yield* appendLoglinesToFile({ logLines });
        // DBQueueError は Error ではない値なので、defect にする前に Error に変換する
        yield* getDBQueue()
          .transaction((tx) => insertLogInfos(tx, logInfos), 'import.insert')
          .pipe(Effect.catch((error) => Effect.die(toError(error))));
        return backup;
      }),
    );
  }

  /**
   * 指定されたパスからlogStoreファイルを収集（ディレクトリ再帰検索対応）
   * 予期しないエラーはthrowされる（Sentryに送信）
   */
  private async collectLogStoreFiles(paths: string[]): Promise<string[]> {
    const allFiles: string[] = [];

    for (const targetPath of paths) {
      // パスの存在確認
      const accessExists = await this.checkPathExists(targetPath);
      if (!accessExists) {
        logger.warn(`Path not found, skipping: ${targetPath}`);
        continue;
      }

      // stat は予期しないエラーなので throw
      const stat = await fs.stat(targetPath);

      if (stat.isFile()) {
        // ファイルの場合：logStoreファイルかどうかチェック
        if (this.isLogStoreFile(targetPath)) {
          allFiles.push(targetPath);
          logger.info(`Added file: ${path.basename(targetPath)}`);
        } else {
          logger.warn(
            `Skipping non-logStore file: ${path.basename(targetPath)}`,
          );
        }
      } else if (stat.isDirectory()) {
        // ディレクトリの場合：再帰検索
        const foundFiles = await this.findLogStoreFilesInDirectory(targetPath);
        pushAll(allFiles, foundFiles);
        logger.info(
          `Found ${foundFiles.length} files in directory: ${path.basename(
            targetPath,
          )}`,
        );
      }
    }

    // 重複除去
    const uniqueFiles = [...new Set(allFiles)];
    logger.info(
      `Collected ${uniqueFiles.length} unique logStore files from ${paths.length} paths`,
    );

    return uniqueFiles;
  }

  /**
   * パスの存在を確認する（Promise 版の内部実装から使う）
   * 存在確認自体の失敗は「存在しない」と区別し、ImportFileAccessFailed を throw する
   */
  private async checkPathExists(targetPath: string): Promise<boolean> {
    const result = await Effect.runPromise(
      Effect.result(pathExistsAsync(targetPath)),
    );
    if (Result.isFailure(result)) {
      throw new ImportFileAccessFailed({
        path: targetPath,
        message: result.failure.code ?? String(result.failure.cause),
        cause: result.failure,
      });
    }
    return result.success;
  }

  /**
   * ディレクトリ内のlogStoreファイルを再帰的に検索
   * 読み取りエラーは警告ログを出力し、読めたファイルのみを返す（部分的成功パターン）
   */
  private async findLogStoreFilesInDirectory(
    dirPath: string,
  ): Promise<string[]> {
    let entries: NodeDirent[];
    // effect-lint-allow-try-catch: 非Effectプレーン関数、部分的成功パターンで読み取りエラーをスキップ
    try {
      entries = (await fs.readdir(dirPath, {
        withFileTypes: true,
      })) as NodeDirent[];
    } catch (error) {
      // ディレクトリ読み取り失敗は警告のみ（部分的成功を許容）
      logger.warnWithSentry({
        message: `Failed to read directory ${dirPath}: ${String(error)}`,
        details: { dirPath },
      });
      return [];
    }

    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isFile()) {
        if (this.isLogStoreFile(fullPath)) {
          files.push(fullPath);
        }
      } else if (entry.isDirectory()) {
        // 再帰検索
        const subDirFiles = await this.findLogStoreFilesInDirectory(fullPath);
        pushAll(files, subDirFiles);
      }
    }

    return files;
  }

  /**
   * ファイルがlogStoreファイルかどうか判定
   */
  private isLogStoreFile(filePath: string): boolean {
    const fileName = path.basename(filePath);
    const extension = path.extname(filePath);

    // .txt拡張子で、logStoreまたはvrchat-albums-exportを含む
    return (
      extension === '.txt' &&
      (fileName.includes('logStore') ||
        filePath.includes('vrchat-albums-export'))
    );
  }
}

// デフォルトインスタンスをエクスポート
export const importService = new ImportService();
