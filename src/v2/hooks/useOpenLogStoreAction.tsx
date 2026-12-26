import { useCallback } from 'react';

import { ToastAction } from '@/components/ui/toast';
import { trpcReact } from '@/trpc';

import { useI18n } from '../i18n/store';

/** 知らせに付ける、ログのフォルダを開くボタンを作る関数を返す */
export const useOpenLogStoreAction = () => {
  const { t } = useI18n();
  const { mutate: openLogStore } =
    trpcReact.openLogStoreOnExplorer.useMutation();

  return useCallback(() => {
    const label = t('common.contextMenu.showInExplorer');
    return (
      <ToastAction altText={label} onClick={() => openLogStore()}>
        {label}
      </ToastAction>
    );
  }, [t, openLogStore]);
};
