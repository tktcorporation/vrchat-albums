import { Effect } from 'effect';
import z from 'zod';

import { runEffect } from '../../lib/effectTRPC';
import { consentedProcedure, router as trpcRouter } from '../../trpc';
import { LOG_SYNC_MODE, type LogSyncMode } from './mode';
import { syncLogs } from './service';
import { syncErrorToUserFacing } from './syncErrorToUserFacing';

const logSyncModeSchema = z.enum([
  LOG_SYNC_MODE.FULL,
  LOG_SYNC_MODE.INCREMENTAL,
]);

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
            Effect.mapError(syncErrorToUserFacing),
          ),
        );

        return { unreadableLogs };
      }),
  });
};
