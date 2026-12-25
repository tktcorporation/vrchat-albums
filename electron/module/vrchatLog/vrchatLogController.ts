import { Effect } from 'effect';
import z from 'zod';

import { runEffect } from '../../lib/effectTRPC';
import {
  ERROR_CATEGORIES,
  type ErrorCode,
  ERROR_CODES,
  UserFacingError,
} from '../../lib/errors';
import { logger } from './../../lib/logger';
import {
  consentedProcedure,
  eventEmitter,
  procedure,
  router as trpcRouter,
} from './../../trpc';
import {
  exportLogStore,
  getExportErrorMessage,
} from './exportService/exportService';
import {
  importHistoryService,
  getImportHistoryErrorMessage,
} from './importHistory/importHistoryService';
import {
  getUndoImportErrorMessage,
  undoImportService,
} from './importHistory/undoImportService';
import {
  getImportErrorMessage,
  importService,
} from './importService/importService';

/**
 * 書き出し・取り込み・元に戻す処理の失敗を、ログに残し、toast で知らせ、画面に返すエラーに変える。
 *
 * 失敗の種類ごとの変換は `vrchatLogRouter()` の中で作る。モジュールの読み込み時に作ると、説明の関数をモックし忘れた
 * テストが、読み込みだけで `TypeError` になるため。
 */
const reportFailureAsUserFacing = <E>(config: {
  /** 英文ログ用ラベル。例: "Export" → `"Export failed: ..."` */
  logLabel: string;
  /** 日本語 toast/userMessage 用ラベル。例: "エクスポート" → `"エクスポートに失敗しました: ..."` */
  userLabel: string;
  /** ドメイン固有のエラーメッセージ抽出関数 */
  extractMessage: (e: E) => string;
  /** ERROR_CODES。デフォルト UNKNOWN */
  code?: ErrorCode;
  /** false なら toast を発行しない */
  emitToast?: boolean;
  /** true なら userMessage を生メッセージのみにする */
  userMessageFromError?: boolean;
}) => {
  return (e: E): UserFacingError => {
    const errorMessage = config.extractMessage(e);
    logger.error({ message: `${config.logLabel} failed: ${errorMessage}` });
    const prefixedMessage = `${config.userLabel}に失敗しました: ${errorMessage}`;
    const userMessage = config.userMessageFromError
      ? errorMessage
      : prefixedMessage;
    if (config.emitToast !== false) {
      eventEmitter.emit('toast', prefixedMessage);
    }
    return UserFacingError.withStructuredInfo({
      code: config.code ?? ERROR_CODES.UNKNOWN,
      category: ERROR_CATEGORIES.UNKNOWN_ERROR,
      message: errorMessage,
      userMessage,
      // 元エラーが Error 派生（Data.TaggedError 等）ならそのまま渡し、
      // そうでないものだけラップ。情報損失を最小化する。
      cause: e instanceof Error ? e : new Error(errorMessage, { cause: e }),
    });
  };
};

export const vrchatLogRouter = () => {
  const mapExportError = reportFailureAsUserFacing({
    logLabel: 'Export',
    userLabel: 'エクスポート',
    code: ERROR_CODES.EXPORT_ERROR,
    extractMessage: getExportErrorMessage,
    userMessageFromError: true,
  });

  const mapImportError = reportFailureAsUserFacing({
    logLabel: 'LogStore import',
    userLabel: 'インポート',
    extractMessage: getImportErrorMessage,
  });

  const mapImportHistoryError = reportFailureAsUserFacing({
    logLabel: 'Import history read',
    userLabel: '取り込みの履歴の読み込み',
    extractMessage: getImportHistoryErrorMessage,
    emitToast: false,
  });

  const mapUndoImportError = reportFailureAsUserFacing({
    logLabel: 'Import undo',
    userLabel: '元に戻す処理',
    extractMessage: getUndoImportErrorMessage,
  });

  return trpcRouter({
    exportLogStoreData: procedure
      .input(
        z.object({
          startDate: z.date().optional(),
          endDate: z.date().optional(),
          outputPath: z.string().optional(),
        }),
      )
      .mutation(async (opts) => {
        const { input } = opts;
        const dateRangeMsg =
          input.startDate && input.endDate
            ? `${input.startDate.toISOString()} to ${input.endDate.toISOString()}`
            : '全期間';
        logger.info(`exportLogStoreData: ${dateRangeMsg}`);

        const result = await runEffect(
          exportLogStore({
            startDate: input.startDate,
            endDate: input.endDate,
            outputBasePath: input.outputPath,
          }).pipe(Effect.mapError(mapExportError)),
        );

        logger.info(
          `Export completed: ${result.exportedFiles.length} files, ${result.totalLogLines} lines`,
        );

        eventEmitter.emit(
          'toast',
          `エクスポート完了: ${result.exportedFiles.length}ファイル、${result.totalLogLines}行`,
        );

        return result;
      }),
    importLogStoreFiles: consentedProcedure
      .input(
        z.object({
          filePaths: z.array(z.string()),
        }),
      )
      .mutation(async (opts) => {
        const { input } = opts;
        logger.info(
          `Starting logStore import for ${input.filePaths.length} files`,
        );

        const result = await runEffect(
          importService
            .importLogStoreFiles(input.filePaths)
            .pipe(Effect.mapError(mapImportError)),
        );

        logger.info(
          `LogStore import completed: ${result.importedData.totalLines} lines from ${result.importedData.processedFiles.length} files`,
        );

        eventEmitter.emit(
          'toast',
          `インポート完了: ${result.importedData.totalLines}行、${result.importedData.processedFiles.length}ファイル`,
        );

        return result;
      }),
    getImportHistory: procedure.query(() => {
      logger.info('Getting import history');

      return runEffect(
        importHistoryService
          .getHistory()
          .pipe(Effect.mapError(mapImportHistoryError)),
      );
    }),
    undoImport: consentedProcedure
      .input(
        z.object({
          importId: z.string(),
        }),
      )
      .mutation(async (opts) => {
        const { input } = opts;
        logger.info(`Undoing import: ${input.importId}`);

        const metadata = await runEffect(
          undoImportService
            .undoImport(input.importId)
            .pipe(Effect.mapError(mapUndoImportError)),
        );

        return { success: true, metadata };
      }),
  });
};
