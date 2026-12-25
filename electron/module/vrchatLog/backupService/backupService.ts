import type { Dirent } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

type NodeDirent = Dirent;

import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { match } from 'ts-pattern';

import { toError } from '../../../lib/errorMapping';
import { getHost } from '../../../lib/host';
import { logger } from '../../../lib/logger';
import { pathExistsAsync } from '../../../lib/pathExists';
import { replaceFile } from '../../../lib/replaceFile';
import {
  BackupHistoryReadFailed,
  BackupJournalUnreadable,
  BackupNotFound,
  type BackupServiceError,
  BackupWriteFailed,
} from './errors';
import { type ImportJournal, ImportJournalSchema } from './importJournal';

const METADATA_FILE_NAME = 'backup-metadata.json';
const JOURNAL_FILE_NAME = 'import-journal.json';

const isNotFound = (error: unknown): boolean =>
  match(error)
    .with({ code: 'ENOENT' }, () => true)
    .otherwise(() => false);

/**
 * BackupServiceError からユーザー向けメッセージを取得
 */
export const getBackupErrorMessage = (error: BackupServiceError): string =>
  match(error)
    .with(
      { _tag: 'BackupWriteFailed' },
      (e) => `バックアップの保存に失敗しました (${e.path}): ${e.message}`,
    )
    .with(
      { _tag: 'BackupJournalUnreadable' },
      (e) => `バックアップを読み込めませんでした (${e.path}): ${e.message}`,
    )
    .with(
      { _tag: 'BackupHistoryReadFailed' },
      (e) => `バックアップ履歴の取得に失敗しました: ${e.message}`,
    )
    .with(
      { _tag: 'BackupNotFound' },
      (e) => `バックアップが見つかりません: ${e.backupId}`,
    )
    .exhaustive();

/**
 * インポートバックアップのメタデータ
 */
export interface ImportBackupMetadata {
  id: string;
  backupTimestamp: Date;
  /** backups の中のフォルダの名前 */
  exportFolderPath: string;
  /** ユーザーが選んだ取り込み元 */
  sourceFiles: string[];
  status: 'completed' | 'rolled_back';
  importTimestamp: Date;
  /** 取り込みで増えた行数。v0.34.0 以前の版が作ったものでは、取り込み前の写しの行数 */
  totalLogLines: number;
  /** 取り込み前の写しのファイル。写しを持たないバックアップでは空 */
  exportedFiles: string[];
}

/** 取り込みの履歴の 1 件 */
export interface ImportHistoryEntry extends ImportBackupMetadata {
  /**
   * 元に戻せるか。まだ戻していない取り込みのうち、いちばん新しい 1 件だけを戻せる。
   * 古い方を先に戻すと、新しい取り込みにも入っていた行まで消えるため。
   *
   * 増えたものの一覧が無いバックアップ（v0.34.0 以前の版が作ったもの）は戻せない。取り込み前の写しは
   * DB から作られていて、どの行が取り込みで増えたのかを決められないため。写しは取り込み元としては読める。
   */
  undoable: boolean;
}

/**
 * 取り込みの履歴と、取り込みを元に戻すための一覧（`ImportJournal`）を、取り込みごとのフォルダに保存する
 *
 * @see docs/log-sync-architecture.md - 取り込みと、元に戻す処理
 * @see ImportService - インポート処理
 * @see RollbackService - ロールバック処理
 */
export class BackupService {
  /**
   * 取り込みを元に戻せるように、増える予定のものを保存する。logStore と DB を変える前に呼ぶ。
   * 取り込みの途中で落ちても、足した分だけを取り除けるようにするため。
   */
  createBackup(props: {
    sourceFiles: string[];
    journal: ImportJournal;
  }): Effect.Effect<ImportBackupMetadata, BackupServiceError> {
    return Effect.gen({ self: this }, function* () {
      const now = new Date();
      const [newest] = yield* this.getBackupHistory();
      // 履歴はこの日時の順に並び、元に戻せる 1 件もこの順で決まる。時計が戻っても、必ず最後の取り込みにする
      const backupTimestamp =
        newest === undefined
          ? now
          : datefns.max([
              now,
              datefns.addMilliseconds(newest.backupTimestamp, 1),
            ]);
      const metadata: ImportBackupMetadata = {
        id: `backup_${datefns.format(backupTimestamp, 'yyyyMMdd_HHmmss_SSS')}`,
        backupTimestamp,
        exportFolderPath: `vrchat-albums-export_${datefns.format(backupTimestamp, 'yyyy-MM-dd_HH-mm-ss-SSS')}`,
        sourceFiles: props.sourceFiles,
        status: 'completed',
        importTimestamp: now,
        totalLogLines: Object.values(props.journal.addedLines).reduce(
          (total, lines) => total + lines.length,
          0,
        ),
        exportedFiles: [],
      };

      const folderPath = this.folderPathOf(metadata.exportFolderPath);
      yield* Effect.tryPromise({
        try: () => fs.mkdir(folderPath, { recursive: true }),
        catch: (e) =>
          new BackupWriteFailed({
            path: folderPath,
            message: toError(e).message,
          }),
      });
      yield* this.writeBackupFile(metadata, JOURNAL_FILE_NAME, props.journal);
      // 履歴に出すのはメタデータのあるフォルダだけなので、最後に書く
      yield* this.saveMetadata(metadata);

      logger.info(`Import backup created: ${metadata.id}`);
      return metadata;
    });
  }

  /** メタデータを保存する。既にあれば置き換える */
  saveMetadata(
    metadata: ImportBackupMetadata,
  ): Effect.Effect<void, BackupServiceError> {
    return this.writeBackupFile(metadata, METADATA_FILE_NAME, metadata);
  }

  /** 取り込みで増えたものの一覧を読む */
  readJournal(
    backup: ImportBackupMetadata,
  ): Effect.Effect<ImportJournal, BackupServiceError> {
    const journalPath = this.journalPathOf(backup.exportFolderPath);
    return Effect.tryPromise({
      try: async () =>
        ImportJournalSchema.parse(
          JSON.parse(await fs.readFile(journalPath, 'utf8')),
        ),
      catch: (e) =>
        new BackupJournalUnreadable({
          path: journalPath,
          message: toError(e).message,
        }),
    });
  }

  private hasJournal(
    folderName: string,
  ): Effect.Effect<boolean, BackupServiceError> {
    return pathExistsAsync(this.journalPathOf(folderName)).pipe(
      Effect.mapError(
        (error) =>
          new BackupHistoryReadFailed({ message: error.message, cause: error }),
      ),
    );
  }

  /**
   * バックアップ履歴を取得
   */
  getBackupHistory(): Effect.Effect<ImportHistoryEntry[], BackupServiceError> {
    return Effect.gen({ self: this }, function* () {
      const backupBasePath = this.getBackupBasePath();

      // バックアップディレクトリが存在しない場合は空配列を返す
      const accessExists = yield* pathExistsAsync(backupBasePath).pipe(
        Effect.mapError(
          (checkError) =>
            new BackupHistoryReadFailed({
              message: `バックアップフォルダにアクセスできません (${backupBasePath}): ${checkError.code ?? String(checkError.cause)}`,
              cause: checkError,
            }),
        ),
      );
      if (!accessExists) {
        return [];
      }

      // ディレクトリ一覧取得 - 失敗は予期しないエラーなのでthrow
      const entries = yield* Effect.tryPromise({
        try: () => fs.readdir(backupBasePath, { withFileTypes: true }),
        catch: (e) => {
          throw e; // Unexpected error
        },
      }) as Effect.Effect<NodeDirent[], BackupServiceError>;

      const backupFolders = entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            entry.name.startsWith('vrchat-albums-export_'),
        )
        .map((entry) => entry.name);

      const backups: ImportBackupMetadata[] = [];
      let hasUnreadableImport = false;

      for (const folderName of backupFolders) {
        const metadataPath = path.join(
          backupBasePath,
          folderName,
          METADATA_FILE_NAME,
        );

        // 個別のメタデータ読み込み失敗は警告のみで継続
        const readExit = yield* Effect.tryPromise({
          try: () => fs.readFile(metadataPath, 'utf8'),
          catch: (e) => e,
        }).pipe(Effect.result);

        if (readExit._tag === 'Failure') {
          logger.warn(
            `Failed to read backup metadata for ${folderName}: ${String(readExit.failure)}`,
          );
          // メタデータは logStore を変える前に書くので、ファイル自体が無ければ、何も取り込まずに終わっている
          hasUnreadableImport ||=
            !isNotFound(readExit.failure) &&
            (yield* this.hasJournal(folderName));
          continue;
        }

        // JSON パースと Date 変換の失敗は個別にスキップ（corrupt ファイルで全体を壊さない）
        const parseExit = yield* Effect.try({
          try: () => {
            const metadata = JSON.parse(
              readExit.success,
            ) as ImportBackupMetadata;
            metadata.backupTimestamp = new Date(metadata.backupTimestamp);
            metadata.importTimestamp = new Date(metadata.importTimestamp);
            return metadata;
          },
          catch: (e) => e,
        }).pipe(Effect.result);

        if (parseExit._tag === 'Failure') {
          // corrupt メタデータは Sentry に送信して検知可能にする
          logger.error({
            message: `Failed to parse backup metadata for ${folderName}`,
            stack:
              parseExit.failure instanceof Error
                ? parseExit.failure
                : new Error(String(parseExit.failure)),
            details: { folderName, metadataPath },
          });
          hasUnreadableImport ||= yield* this.hasJournal(folderName);
          continue;
        }

        // ユーザーがフォルダを複製したものは、同じ取り込みを 2 件に見せるので履歴に入れない
        if (parseExit.success.exportFolderPath !== folderName) {
          logger.warn(`Skipping copied backup folder: ${folderName}`);
          continue;
        }

        backups.push(parseExit.success);
      }

      // 作成日時で降順ソート（新しいものが先頭）
      backups.sort((a, b) =>
        datefns.compareDesc(a.backupTimestamp, b.backupTimestamp),
      );

      const newestLive = backups.find(({ status }) => status === 'completed');
      // 履歴を読めない取り込みは、どれより新しいか分からないので、1 件でもあれば何も戻せないとみなす
      const undoableId =
        newestLive !== undefined &&
        !hasUnreadableImport &&
        (yield* this.hasJournal(newestLive.exportFolderPath))
          ? newestLive.id
          : null;
      return backups.map((backup) => ({
        ...backup,
        undoable: backup.id === undoableId,
      }));
    });
  }

  /**
   * 指定されたIDのバックアップを取得
   */
  getBackup(
    backupId: string,
  ): Effect.Effect<ImportHistoryEntry, BackupServiceError> {
    return Effect.gen({ self: this }, function* () {
      const history = yield* this.getBackupHistory();

      const backup = history.find((b) => b.id === backupId);
      if (!backup) {
        return yield* Effect.fail(new BackupNotFound({ backupId }));
      }

      return backup;
    });
  }

  /**
   * バックアップの基本パスを取得
   */
  getBackupBasePath(): string {
    return path.join(getHost().info.paths.userData, 'backups');
  }

  private folderPathOf(folderName: string): string {
    return path.join(this.getBackupBasePath(), folderName);
  }

  private journalPathOf(folderName: string): string {
    return path.join(this.folderPathOf(folderName), JOURNAL_FILE_NAME);
  }

  private writeBackupFile(
    backup: ImportBackupMetadata,
    fileName: string,
    content: ImportBackupMetadata | ImportJournal,
  ): Effect.Effect<void, BackupServiceError> {
    return replaceFile(
      path.join(this.folderPathOf(backup.exportFolderPath), fileName),
      JSON.stringify(content, null, 2),
    ).pipe(
      Effect.mapError(
        (error) =>
          new BackupWriteFailed({ path: error.path, message: error.message }),
      ),
    );
  }
}

// デフォルトインスタンスをエクスポート
export const backupService = new BackupService();
