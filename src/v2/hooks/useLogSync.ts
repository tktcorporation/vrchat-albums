import { invalidatePhotoGalleryQueries } from '@/queryClient';
import { trpcReact } from '@/trpc';

import { useI18n } from '../i18n/store';
import { ERROR_CODES, parseErrorFromTRPC } from '../types/errors';
import { useToast } from './use-toast';
import { useLogsNotStoredNotice } from './useLogsNotStoredNotice';
import { useUnreadableLogsNotice } from './useUnreadableLogsNotice';

/**
 * ログ同期のモード定義
 */
export const LOG_SYNC_MODE = {
  /**
   * 全件処理モード
   * - 初回起動時
   * - 設定画面からの手動更新時
   */
  FULL: 'FULL',
  /**
   * 差分処理モード
   * - 通常の更新時
   * - バックグラウンド更新時
   */
  INCREMENTAL: 'INCREMENTAL',
} as const;

export type LogSyncMode = (typeof LOG_SYNC_MODE)[keyof typeof LOG_SYNC_MODE];

interface UseLogSyncOptions {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
}

/**
 * ログの同期処理を統一的に扱うカスタムフック
 * ログの保存 → DB への登録の順序を保証する
 */
export const useLogSync = (options?: UseLogSyncOptions) => {
  const { toast: showToast } = useToast();
  const { t } = useI18n();
  const utils = trpcReact.useUtils();
  const notifyUnreadableLogs = useUnreadableLogsNotice();
  const notifyLogsNotStored = useLogsNotStoredNotice();

  const syncLogsMutation = trpcReact.logSync.syncLogs.useMutation({
    onSuccess: ({ unreadableLogs }) => {
      // キャッシュの無効化
      void invalidatePhotoGalleryQueries(utils);
      notifyUnreadableLogs(unreadableLogs);
      options?.onSuccess?.();
    },
    onError: (error) => {
      if (
        parseErrorFromTRPC(error).code === ERROR_CODES.LOG_STORE_WRITE_FAILED
      ) {
        notifyLogsNotStored();
      } else {
        showToast({
          variant: 'destructive',
          title: t('common.syncFailed'),
          description: error.message,
        });
      }
      options?.onError?.(error);
    },
  });

  /**
   * ログの同期を実行する
   * @param mode 同期モード (FULL: 全件処理, INCREMENTAL: 差分処理)
   */
  const sync = async (mode: LogSyncMode) => {
    await syncLogsMutation.mutateAsync({ mode });
  };

  return {
    sync,
    isLoading: syncLogsMutation.isPending,
    isError: syncLogsMutation.isError,
    error: syncLogsMutation.error,
  };
};
