import { useCallback } from 'react';

import { ToastAction } from '@/components/ui/toast';
import { trpcClient } from '@/trpc';

import { formatYearMonthLabel } from '../components/startup/progressDetail';
import { useI18n } from '../i18n/store';
import { useToast } from './use-toast';

/** 名前を出す月の数。残りは数だけを出す */
const MAX_MONTHS = 3;

/** 保存したログのうち、読めなかったファイル */
export interface UnreadableLogFile {
  path: string;
  /** どの月（`YYYY-MM`）のログか。月に分ける前の版のファイルなら null */
  yearMonth: string | null;
}

/**
 * 保存したログに読めないファイルがあったことを、どの月かと、そのフォルダを開くボタンで知らせる関数を返す。
 * 読めないファイルが無ければ、何も出さない。
 */
export const useUnreadableLogsNotice = () => {
  const { toast } = useToast();
  const { t, language } = useI18n();

  return useCallback(
    (files: readonly UnreadableLogFile[]) => {
      const [first] = files;
      if (first === undefined) {
        return;
      }
      const months = [...new Set(files.map(({ yearMonth }) => yearMonth))];
      const labels = months
        .slice(0, MAX_MONTHS)
        .map((month) =>
          month === null
            ? t('common.unreadableLogs.beforeMonthly')
            : formatYearMonthLabel(month, language),
        );
      if (months.length > MAX_MONTHS) {
        labels.push(
          t('common.unreadableLogs.more').replace(
            '{count}',
            String(months.length - MAX_MONTHS),
          ),
        );
      }
      const openFolder = t('common.contextMenu.showInExplorer');
      toast({
        variant: 'warning',
        title: t('common.unreadableLogs.title'),
        description: new Intl.ListFormat(language).format(labels),
        action: (
          <ToastAction
            altText={openFolder}
            onClick={() => void trpcClient.openDirOnExplorer.mutate(first.path)}
          >
            {openFolder}
          </ToastAction>
        ),
        duration: 15_000,
      });
    },
    [toast, t, language],
  );
};
