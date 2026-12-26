import { useCallback } from 'react';

import { useI18n } from '../i18n/store';
import { useToast } from './use-toast';
import { useOpenLogStoreAction } from './useOpenLogStoreAction';

/** VRChat の新しいログを保存できなかったことを、ログのフォルダを開くボタンと一緒に知らせる関数を返す */
export const useLogsNotStoredNotice = () => {
  const { toast } = useToast();
  const { t } = useI18n();
  const createOpenAction = useOpenLogStoreAction();

  return useCallback(() => {
    toast({
      variant: 'destructive',
      title: t('common.logsNotStored.title'),
      description: t('common.logsNotStored.description'),
      action: createOpenAction(),
      duration: 15_000,
    });
  }, [toast, t, createOpenAction]);
};
