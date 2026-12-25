import type { Dirent } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import * as datefns from 'date-fns';
import { Effect } from 'effect';
import { match } from 'ts-pattern';
import { z } from 'zod';

import { toError } from '../../../lib/errorMapping';
import { getHost } from '../../../lib/host';
import { logger } from '../../../lib/logger';
import { pathExistsAsync } from '../../../lib/pathExists';
import { replaceFile } from '../../../lib/replaceFile';
import {
  ImportHistoryReadFailed,
  ImportJournalUnreadable,
  ImportNotFound,
  type ImportHistoryError,
  ImportHistoryWriteFailed,
} from './errors';
import { type ImportJournal, ImportJournalSchema } from './importJournal';

const METADATA_FILE_NAME = 'backup-metadata.json';
const JOURNAL_FILE_NAME = 'import-journal.json';
/** 取り込みごとのフォルダの名前。書き出しのフォルダと同じ形なのは、v0.34.0 以前の版が、取り込む前の記録をここへ書き出していたため */
const FOLDER_PREFIX = 'vrchat-albums-export_';

const toFolderName = (backupTimestamp: Date): string =>
  `${FOLDER_PREFIX}${datefns.format(backupTimestamp, 'yyyy-MM-dd_HH-mm-ss-SSS')}`;

const isNotFound = (error: unknown): boolean =>
  match(error)
    .with({ code: 'ENOENT' }, () => true)
    .otherwise(() => false);

/** ユーザーに見せる、失敗の説明 */
export const getImportHistoryErrorMessage = (
  error: ImportHistoryError,
): string =>
  match(error)
    .with(
      { _tag: 'ImportHistoryWriteFailed' },
      (e) => `取り込みの履歴を保存できませんでした (${e.path}): ${e.message}`,
    )
    .with(
      { _tag: 'ImportJournalUnreadable' },
      (e) => `取り込みの履歴を読み込めませんでした (${e.path}): ${e.message}`,
    )
    .with(
      { _tag: 'ImportHistoryReadFailed' },
      (e) => `取り込みの履歴を読み込めませんでした: ${e.message}`,
    )
    .with(
      { _tag: 'ImportNotFound' },
      (e) => `取り込みの履歴が見つかりません: ${e.importId}`,
    )
    .exhaustive();

/** JSON に書いた日時。日時として読めない文字列は、並べ替えや書式化で例外になる前にここで止める */
const StoredDateSchema = z
  .string()
  .transform((value) => new Date(value))
  .pipe(z.date());

/**
 * 取り込みの履歴 1 件として、`backup-metadata.json` に保存するもの。
 *
 * ファイル名とフィールド名は、取り込む前の DB を写して残していた v0.34.0 以前の版が決めたもの。その版の履歴も
 * 読み、その版へ戻しても履歴が読めるよう、名前を変えない。
 */
const ImportMetadataSchema = z.object({
  id: z.string(),
  /** 履歴に並べる順。元に戻せる 1 件も、この日時がいちばん新しいもの */
  backupTimestamp: StoredDateSchema,
  /** 履歴と、増えたものの一覧を置く、backups の中のフォルダの、作ったときの名前 */
  exportFolderPath: z.string(),
  /** ユーザーが選んだ取り込み元 */
  sourceFiles: z.array(z.string()),
  /** `completed` は、まだ元に戻していない取り込み。取り込む前に書くので、途中で止まった取り込みも含む */
  status: z.enum(['completed', 'rolled_back']),
  importTimestamp: StoredDateSchema,
  /** 取り込みで増えた行数。v0.34.0 以前の版が作ったものでは、取り込み前の写しの行数 */
  totalLogLines: z.number(),
  /** 取り込み前の写しのファイル。v0.35.0 からは写しを作らないので空 */
  exportedFiles: z.array(z.string()),
});
export type ImportMetadata = z.infer<typeof ImportMetadataSchema>;

/** 取り込みごとのフォルダを読んだ結果 */
type FolderContent =
  | { kind: 'import'; metadata: ImportMetadata }
  /** 履歴に出せないが、取り込んでいるかもしれない */
  | { kind: 'unreadable' }
  /** 取り込みの履歴が無い。何も取り込まずに終わったものか、関係の無いフォルダ */
  | { kind: 'notImport' };

/** 取り込みごとのフォルダから読めた履歴 */
interface FoundImport {
  folderName: string;
  metadata: ImportMetadata;
}

/**
 * 作ったときの名前のままのフォルダか。名前が違うものは、ユーザーが名前を変えたか、複製したもの。
 *
 * 元に戻した印は元のフォルダにだけ書くので、名前が違うものだけが残っていると、もう戻したかどうか分からない。
 */
const isOriginal = ({ folderName, metadata }: FoundImport): boolean =>
  metadata.exportFolderPath === folderName;

/**
 * 同じ取り込みの履歴を 1 件にまとめる。複製のどれかに元に戻した印があれば、それを選ぶ。
 * 無ければ、元のフォルダのものを選ぶ。
 */
const pickOnePerImport = (found: readonly FoundImport[]): FoundImport[] =>
  [...new Set(found.map(({ metadata }) => metadata.id))].flatMap((id) => {
    const copies = found.filter(({ metadata }) => metadata.id === id);
    return (
      copies.find(({ metadata }) => metadata.status === 'rolled_back') ??
      copies.find(isOriginal) ??
      copies[0]
    );
  });

/** 取り込みの履歴の 1 件 */
export interface ImportHistoryEntry extends ImportMetadata {
  /**
   * 元に戻せるか。まだ戻していない取り込みのうち、いちばん新しい 1 件だけを戻せる。
   * 古い方を先に戻すと、新しい取り込みにも入っていた行まで消えるため。
   *
   * 増えたものの一覧が無い取り込み（v0.34.0 以前の版の履歴）は戻せない。取り込み前の写しは
   * DB から作られていて、どの行が取り込みで増えたのかを決められないため。写しは取り込み元としては読める。
   */
  undoable: boolean;
}

/**
 * 取り込みの履歴と、取り込みを元に戻すための一覧（`ImportJournal`）を、取り込みごとのフォルダに保存する
 *
 * @see docs/log-sync-architecture.md - 取り込みと、元に戻す処理
 * @see ImportService - 取り込み
 * @see UndoImportService - 取り込みを元に戻す
 */
export class ImportHistoryService {
  /**
   * 取り込みを元に戻せるように、増える予定のものを保存する。logStore と DB を変える前に呼ぶ。
   * 取り込みの途中で落ちても、足した分だけを取り除けるようにするため。
   */
  recordUpcomingImport(props: {
    sourceFiles: string[];
    journal: ImportJournal;
  }): Effect.Effect<ImportMetadata, ImportHistoryError> {
    return Effect.gen({ self: this }, function* () {
      const now = new Date();
      const [newest] = yield* this.getHistory();
      // 履歴はこの日時の順に並び、元に戻せる 1 件もこの順で決まる。時計が戻っても、必ず最後の取り込みにする
      let backupTimestamp =
        newest === undefined
          ? now
          : datefns.max([
              now,
              datefns.addMilliseconds(newest.backupTimestamp, 1),
            ]);
      // 壊れて読めない履歴の日時は上の計算に入らないので、そのフォルダと同じ名前になることがある。上書きしないよう避ける
      const usedNames = new Set(yield* this.listFolders());
      while (usedNames.has(toFolderName(backupTimestamp))) {
        backupTimestamp = datefns.addMilliseconds(backupTimestamp, 1);
      }
      const metadata: ImportMetadata = {
        id: `backup_${datefns.format(backupTimestamp, 'yyyyMMdd_HHmmss_SSS')}`,
        backupTimestamp,
        exportFolderPath: toFolderName(backupTimestamp),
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
        try: async () => {
          await fs.mkdir(this.historyDir(), { recursive: true });
          // recursive を付けると、同じ名前のフォルダがあっても成功し、中の履歴を上書きしてしまう
          await fs.mkdir(folderPath);
        },
        catch: (e) =>
          new ImportHistoryWriteFailed({
            path: folderPath,
            message: toError(e).message,
          }),
      });
      yield* this.writeHistoryFile(metadata, JOURNAL_FILE_NAME, props.journal);
      // 履歴に出すのはメタデータのあるフォルダだけなので、最後に書く
      yield* this.saveMetadata(metadata);

      logger.info(`Import recorded: ${metadata.id}`);
      return metadata;
    });
  }

  /** メタデータを保存する。既にあれば置き換える */
  saveMetadata(
    metadata: ImportMetadata,
  ): Effect.Effect<void, ImportHistoryError> {
    return this.writeHistoryFile(metadata, METADATA_FILE_NAME, metadata);
  }

  /** 取り込みで増えたものの一覧を読む */
  readJournal(
    metadata: ImportMetadata,
  ): Effect.Effect<ImportJournal, ImportHistoryError> {
    const journalPath = this.journalPathOf(metadata.exportFolderPath);
    return Effect.tryPromise({
      try: async () =>
        ImportJournalSchema.parse(
          JSON.parse(await fs.readFile(journalPath, 'utf8')),
        ),
      catch: (e) =>
        new ImportJournalUnreadable({
          path: journalPath,
          message:
            e instanceof SyntaxError || e instanceof z.ZodError
              ? '中身が壊れています'
              : toError(e).message,
        }),
    });
  }

  /** 増えたものの一覧があるか。権限などで調べられなければ `ifUnknown` を返す */
  private hasJournal(
    folderName: string,
    { ifUnknown }: { ifUnknown: boolean },
  ): Effect.Effect<boolean> {
    return pathExistsAsync(this.journalPathOf(folderName)).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          logger.warn(
            `Failed to check import journal in ${folderName}: ${error.message}`,
          );
          return ifUnknown;
        }),
      ),
    );
  }

  /**
   * 取り込みの履歴を、新しい順に返す。`backups` のフォルダが無ければ空
   */
  getHistory(): Effect.Effect<ImportHistoryEntry[], ImportHistoryError> {
    return Effect.gen({ self: this }, function* () {
      const found: FoundImport[] = [];
      const unreadableFolders: string[] = [];
      for (const folderName of yield* this.listFolders()) {
        const content = yield* this.readMetadata(folderName);
        match(content)
          .with({ kind: 'import' }, ({ metadata }) => {
            found.push({ folderName, metadata });
          })
          .with({ kind: 'unreadable' }, () => {
            unreadableFolders.push(folderName);
          })
          .with({ kind: 'notImport' }, () => {})
          .exhaustive();
      }
      const imports = pickOnePerImport(found).toSorted((a, b) =>
        datefns.compareDesc(
          a.metadata.backupTimestamp,
          b.metadata.backupTimestamp,
        ),
      );

      const undoableId = yield* this.findUndoableId(imports, unreadableFolders);
      return imports.map(({ metadata }) => ({
        ...metadata,
        undoable: metadata.id === undoableId,
      }));
    });
  }

  /** `backups` の中のフォルダの名前を返す。名前を変えたフォルダも見落とさないよう、名前では選ばない */
  private listFolders(): Effect.Effect<string[], ImportHistoryError> {
    return Effect.gen({ self: this }, function* () {
      const historyDir = this.historyDir();
      const exists = yield* pathExistsAsync(historyDir).pipe(
        Effect.mapError(
          (checkError) =>
            new ImportHistoryReadFailed({
              message: `フォルダにアクセスできません (${historyDir}): ${checkError.code ?? String(checkError.cause)}`,
              cause: checkError,
            }),
        ),
      );
      if (!exists) {
        return [];
      }
      // あるのに並べられないのは予期しないエラーなので、defect にして Sentry に送る
      const entries: Dirent[] = yield* Effect.promise(() =>
        fs.readdir(historyDir, { withFileTypes: true }),
      );
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    });
  }

  /** 1 つのフォルダの履歴を読む。1 件が壊れても、ほかの履歴は見られるよう、失敗にはしない */
  private readMetadata(folderName: string): Effect.Effect<FolderContent> {
    return Effect.gen({ self: this }, function* () {
      const metadataPath = path.join(
        this.folderPathOf(folderName),
        METADATA_FILE_NAME,
      );
      const file = yield* Effect.tryPromise({
        try: () => fs.readFile(metadataPath, 'utf8'),
        catch: (e) => e,
      }).pipe(Effect.result);
      if (file._tag === 'Failure') {
        // 履歴は logStore を変える前に書くので、ファイル自体が無ければ、何も取り込まずに終わっている
        if (isNotFound(file.failure)) {
          return { kind: 'notImport' };
        }
        logger.warn(
          `Failed to read import metadata for ${folderName}: ${String(file.failure)}`,
        );
        return { kind: 'unreadable' };
      }

      const parsed = yield* Effect.try({
        try: () => ImportMetadataSchema.parse(JSON.parse(file.success)),
        catch: toError,
      }).pipe(Effect.result);
      if (parsed._tag === 'Failure') {
        logger.error({
          message: `Failed to parse import metadata for ${folderName}`,
          stack: parsed.failure,
          details: { folderName, metadataPath },
        });
        return { kind: 'unreadable' };
      }
      return { kind: 'import', metadata: parsed.success };
    });
  }

  /** 元に戻せる 1 件の ID を返す。無ければ null */
  private findUndoableId(
    /** 新しい順に並んだ履歴 */
    imports: readonly FoundImport[],
    unreadableFolders: readonly string[],
  ): Effect.Effect<string | null> {
    return Effect.gen({ self: this }, function* () {
      // 履歴を読めない取り込みは、どれより新しいか分からないので、1 件でもあれば何も戻せないとみなす。
      // 一覧があるかを調べられないときも、あるとみなす
      for (const folderName of unreadableFolders) {
        if (yield* this.hasJournal(folderName, { ifUnknown: true })) {
          return null;
        }
      }
      // 戻したかどうか分からないものがいちばん新しければ、飛ばして古い方を戻すことはしない
      const newest = imports.find(
        ({ metadata }) => metadata.status === 'completed',
      );
      return newest !== undefined &&
        isOriginal(newest) &&
        (yield* this.hasJournal(newest.folderName, { ifUnknown: false }))
        ? newest.metadata.id
        : null;
    });
  }

  /**
   * 履歴の 1 件を返す。無ければ失敗する
   */
  getImport(
    importId: string,
  ): Effect.Effect<ImportHistoryEntry, ImportHistoryError> {
    return Effect.gen({ self: this }, function* () {
      const history = yield* this.getHistory();
      const entry = history.find(({ id }) => id === importId);
      return entry ?? (yield* new ImportNotFound({ importId }));
    });
  }

  /** 取り込みごとのフォルダを置く場所。名前は、v0.34.0 以前の版の履歴も読めるよう、`backups` のまま変えない */
  private historyDir(): string {
    return path.join(getHost().info.paths.userData, 'backups');
  }

  private folderPathOf(folderName: string): string {
    return path.join(this.historyDir(), folderName);
  }

  private journalPathOf(folderName: string): string {
    return path.join(this.folderPathOf(folderName), JOURNAL_FILE_NAME);
  }

  private writeHistoryFile(
    metadata: ImportMetadata,
    fileName: string,
    content: ImportMetadata | ImportJournal,
  ): Effect.Effect<void, ImportHistoryError> {
    return replaceFile(
      path.join(this.folderPathOf(metadata.exportFolderPath), fileName),
      JSON.stringify(content, null, 2),
    ).pipe(
      Effect.mapError(
        (error) =>
          new ImportHistoryWriteFailed({
            path: error.path,
            message: error.message,
          }),
      ),
    );
  }
}

export const importHistoryService = new ImportHistoryService();
