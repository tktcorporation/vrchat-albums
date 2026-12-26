import { Effect } from 'effect';
import { match } from 'ts-pattern';
import z from 'zod';

import { runEffect } from '../../lib/effectTRPC';
import { mapToUnknownError, toUserFacing } from '../../lib/errorMapping';
import {
  ERROR_CATEGORIES,
  ERROR_CODES,
  type UserFacingError,
} from '../../lib/errors';
import { consentedProcedure, router as trpcRouter } from '../../trpc';
import { LOG_SYNC_MODE, type LogSyncMode } from './mode';
import { syncLogs } from './service';

const logSyncModeSchema = z.enum([
  LOG_SYNC_MODE.FULL,
  LOG_SYNC_MODE.INCREMENTAL,
]);

const mapDirNotFound = toUserFacing({
  code: ERROR_CODES.VRCHAT_DIRECTORY_SETUP_REQUIRED,
  category: ERROR_CATEGORIES.SETUP_REQUIRED,
  userMessage:
    'VRChatのログのフォルダが見つかりません。設定でフォルダの場所を確認してください。VRChatをまだ起動していなければ、一度起動してからもう一度お試しください。',
});
const mapFilesNotFound = toUserFacing({
  code: ERROR_CODES.FILE_NOT_FOUND,
  category: ERROR_CATEGORIES.FILE_NOT_FOUND,
  userMessage:
    'VRChatのログが見つかりません。VRChatを一度起動するか、設定でログのフォルダの場所を確認してください。',
});
const mapUnknown = mapToUnknownError('ログ同期中にエラーが発生しました。');

/** ログ同期の失敗を、画面に出すエラーに変える */
const mapSyncErrorToUserFacing = (
  error: Effect.Error<ReturnType<typeof syncLogs>>,
): UserFacingError =>
  match(error)
    .with({ code: 'LOG_FILE_DIR_NOT_FOUND' }, mapDirNotFound)
    .with({ code: 'LOG_FILES_NOT_FOUND' }, mapFilesNotFound)
    .otherwise(mapUnknown);

/**
 * ログ同期のためのtRPCルーター
 */
export const logSyncRouter = () => {
  return trpcRouter({
    /**
     * ログの同期を実行する
     *
     * @param mode 同期モード (FULL: 全件処理, INCREMENTAL: 差分処理)
     * @returns unreadableLogs は `RegisteredLogs` を参照。画面で知らせる
     */
    syncLogs: consentedProcedure
      .input(
        z.object({
          mode: logSyncModeSchema,
        }),
      )
      .mutation(async ({ input }) => {
        const { unreadableLogs } = await runEffect(
          syncLogs(input.mode as LogSyncMode).pipe(
            Effect.mapError(mapSyncErrorToUserFacing),
          ),
        );

        return { unreadableLogs };
      }),
  });
};
