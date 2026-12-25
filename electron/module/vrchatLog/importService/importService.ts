import type { Dirent } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

type NodeDirent = Dirent;

import { Effect } from 'effect';
import { match, P } from 'ts-pattern';

import { getDBQueue } from '../../../lib/dbQueue';
import { toError } from '../../../lib/errorMapping';
import { logger } from '../../../lib/logger';
import { pushAll } from '../../../lib/pushAll';
import {
  findUnregistered,
  insertLogInfos,
  toLogRecordKey,
} from '../../logInfo/logRecords';
import {
  isRawLogMissing,
  reloadRawLogsHoldingLock,
  withLogSyncLock,
} from '../../logSync/service';
import {
  backupService,
  getBackupErrorMessage,
  type ImportBackupMetadata,
} from '../backupService/backupService';
import { isInPartialExport } from '../exportService/exportService';
import {
  createLeftoverFilter,
  isCompressed,
  readLogFile,
} from '../fileHandlers/compressedFile';
import {
  appendLinesByMonth,
  findUnstoredLines,
} from '../fileHandlers/logStorageManager';
import { castToVRChatLogLine, type VRChatLogLine } from '../model';
import { convertLogLinesToWorldAndPlayerJoinLogInfos } from '../parsers';
import {
  ImportBackupFailed,
  ImportFileAccessFailed,
  ImportInterrupted,
  ImportNoFilesFound,
  type ImportServiceError,
  ImportSyncFailed,
} from './errors';

/**
 * ImportServiceError からユーザー向けメッセージを取得
 */
export const getImportErrorMessage = (error: ImportServiceError): string =>
  match(error)
    .with(
      { _tag: 'ImportNoFilesFound' },
      (e) =>
        `インポート対象のlogStoreファイルが見つかりませんでした: ${e.paths.map((p) => path.basename(p)).join(', ')}`,
    )
    .with(
      { _tag: 'ImportBackupFailed' },
      (e) => `バックアップに失敗しました: ${e.message}`,
    )
    .with(
      { _tag: 'ImportFileAccessFailed' },
      (e) => `ファイルにアクセスできません: ${e.path} (${e.message})`,
    )
    .with(
      { _tag: 'ImportSyncFailed' },
      (e) => `VRChatのログを読めないため、取り込みませんでした: ${e.message}`,
    )
    .with(
      { _tag: 'ImportInterrupted' },
      (e) =>
        `途中で止まりました。履歴の「元に戻す」で、足した分を取り除けます: ${e.message}`,
    )
    .exhaustive();

/**
 * ドライブの直下に OS が作る、中を読めないフォルダ。ドライブごと選んだときに取り込みを止めないよう、読めなければ飛ばす。
 * 大文字と小文字はドライブによって違う（`$Recycle.Bin` など）ので、小文字にそろえて比べる
 */
const SYSTEM_DIRS = new Set([
  'system volume information',
  '$recycle.bin',
  'recovery',
  '.trashes',
  '.spotlight-v100',
  '.fseventsd',
]);

/** 読めないパスがあれば取り込みを止める */
const failAccess =
  (targetPath: string) =>
  (cause: unknown): never => {
    throw new ImportFileAccessFailed({
      path: targetPath,
      message: toError(cause).message,
      cause,
    });
  };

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
 * 並べ替えに使う値。同じ月の中では、アプリが読む順（圧縮したもの、標準の名前、分けて書いた月の続き）に並べる。
 * 拡張子のまま比べると、続き（`logStore-YYYY-MM-<日時>.txt`）が標準の名前より先に並ぶので、拡張子は除く
 */
const readingOrder = (filePath: string): string =>
  isCompressed(filePath)
    ? filePath.slice(0, -'.txt.gz'.length)
    : `${filePath.slice(0, -'.txt'.length)}\0`;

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
            .with(
              P.instanceOf(ImportFileAccessFailed),
              P.instanceOf(ImportNoFilesFound),
              (expected) => expected,
            )
            .otherwise((unexpected) => {
              // Unexpected errors should propagate
              throw unexpected;
            }),
      });
      if (filePaths.length === 0) {
        return yield* Effect.fail(new ImportNoFilesFound({ paths }));
      }

      const logLines: VRChatLogLine[] = [];
      const excludeLeftover = createLeftoverFilter();
      for (const filePath of filePaths) {
        const content = yield* Effect.tryPromise({
          try: () => readLogFile(filePath).then(String),
          catch: (cause) =>
            new ImportFileAccessFailed({
              path: filePath,
              message: toError(cause).message,
              cause,
            }),
        });
        pushAll(
          logLines,
          excludeLeftover(
            filePath,
            content
              .split('\n')
              .map((line) => castToVRChatLogLine(line.replace(/\r$/, '')))
              .filter((line) => line.trim() !== ''),
          ),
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
        // 先に VRChat のログをすべて読む。差分同期は DB の最新の日時より前の行を読まないので、前の取り込みで
        // 新しい記録が入っていると、VRChat のログにもある行が「この取り込みで増えた行」に混ざってしまう。
        // VRChat のログが無い PC への取り込みでは、読むものが無いので続ける
        yield* reloadRawLogsHoldingLock(lock).pipe(
          Effect.catchIf(isRawLogMissing, () => Effect.void),
          Effect.mapError(
            (error) => new ImportSyncFailed({ message: error.message }),
          ),
        );

        const unstoredLines = yield* findUnstoredLines(logLines).pipe(
          Effect.mapError(
            (error) => new ImportBackupFailed({ message: error.message }),
          ),
        );
        const { logInfos } =
          convertLogLinesToWorldAndPlayerJoinLogInfos(logLines);
        const backup = yield* backupService
          .createBackup({
            sourceFiles,
            journal: {
              version: 1,
              addedLines: Object.fromEntries(
                [...unstoredLines].map(([yearMonth, lines]) => [
                  yearMonth,
                  [...lines],
                ]),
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

        yield* appendLinesByMonth(unstoredLines).pipe(
          Effect.andThen(
            getDBQueue()
              .transaction(
                (tx) => insertLogInfos(tx, logInfos),
                'import.insert',
              )
              .pipe(Effect.orDie),
          ),
          Effect.catchDefect((cause) =>
            Effect.fail(
              new ImportInterrupted({ message: toError(cause).message, cause }),
            ),
          ),
        );
        return backup;
      }),
    );
  }

  /**
   * 指定されたパスからlogStoreファイルを収集（ディレクトリ再帰検索対応）
   * 選んだものの一部だけを取り込んで成功と伝えないよう、ログの無いパスが 1 つでもあれば失敗する
   * 予期しないエラーはthrowされる（Sentryに送信）
   */
  private async collectLogStoreFiles(paths: string[]): Promise<string[]> {
    const allFiles: string[] = [];
    const pathsWithoutLogs: string[] = [];

    for (const targetPath of paths) {
      if (isInPartialExport(targetPath)) {
        throw new ImportFileAccessFailed({
          path: targetPath,
          message: '書き出しの途中で止まったフォルダです',
          cause: null,
        });
      }
      const stat = await fs.stat(targetPath).catch(failAccess(targetPath));
      const files = await match(stat)
        .when(
          (target) => target.isDirectory(),
          () => this.findLogStoreFilesInDirectory(targetPath),
        )
        .otherwise(() => (this.isLogStoreFile(targetPath) ? [targetPath] : []));
      if (files.length === 0) {
        pathsWithoutLogs.push(targetPath);
      }
      pushAll(allFiles, files);
    }
    if (pathsWithoutLogs.length > 0) {
      throw new ImportNoFilesFound({ paths: pathsWithoutLogs });
    }

    // ワールド参加の 2 行は月をまたぐことがあるので、どの順に選んでも、フォルダごとに古い月から続けて読む
    const uniqueFiles = [...new Set(allFiles)].toSorted((a, b) =>
      readingOrder(a) < readingOrder(b) ? -1 : 1,
    );
    logger.info(
      `Collected ${uniqueFiles.length} unique logStore files from ${paths.length} paths`,
    );

    return uniqueFiles;
  }

  /**
   * ディレクトリ内のlogStoreファイルを再帰的に検索
   */
  private async findLogStoreFilesInDirectory(
    dirPath: string,
  ): Promise<string[]> {
    const entries: NodeDirent[] = await fs
      .readdir(dirPath, { withFileTypes: true })
      .catch(failAccess(dirPath));

    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isFile()) {
        if (this.isLogStoreFile(fullPath)) {
          files.push(fullPath);
        }
      } else if (
        entry.isDirectory() &&
        // 途中で落ちた書き出し。欠けているので、並んでいる完成した書き出しに混ぜない
        !isInPartialExport(fullPath)
      ) {
        const subDirFiles = await this.findLogStoreFilesInDirectory(
          fullPath,
        ).catch((error: unknown) => {
          if (SYSTEM_DIRS.has(entry.name.toLowerCase())) {
            return [];
          }
          throw error;
        });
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

    // .txt（圧縮したものは .txt.gz）で、logStoreまたはvrchat-albums-exportを含む
    return (
      /\.txt(\.gz)?$/.test(fileName) &&
      (fileName.includes('logStore') ||
        filePath.includes('vrchat-albums-export'))
    );
  }
}

// デフォルトインスタンスをエクスポート
export const importService = new ImportService();
