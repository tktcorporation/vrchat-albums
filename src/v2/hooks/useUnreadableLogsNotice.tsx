import { useCallback } from 'react';

import { formatYearMonthLabel } from '../components/startup/progressDetail';
import { useI18n } from '../i18n/store';
import { useToast } from './use-toast';
import { useOpenLogStoreAction } from './useOpenLogStoreAction';

/** 名前を出す数。残りは数だけを出す */
const MAX_NAMES = 3;

const YEAR_MONTH_PATTERN = /^\d{4}-\d{2}$/u;

/**
 * 保存したログに読めないものがあったことを、どの月かと、ログのフォルダを開くボタンで知らせる関数を返す。
 * 読めないものが無ければ、何も出さない。
 *
 * 渡すのは、月（`YYYY-MM`）か、月に分ける前のファイルの名前か、開けなかったログのフォルダの名前。
 */
export const useUnreadableLogsNotice = () => {
  const { toast } = useToast();
  const { t, language } = useI18n();
  const createOpenAction = useOpenLogStoreAction();

  return useCallback(
    (unreadableLogs: readonly string[]) => {
      if (unreadableLogs.length === 0) {
        return;
      }
      const names = unreadableLogs
        .slice(0, MAX_NAMES)
        .map((name) =>
          YEAR_MONTH_PATTERN.test(name)
            ? formatYearMonthLabel(name, language)
            : name,
        );
      if (unreadableLogs.length > MAX_NAMES) {
        names.push(
          t('common.unreadableLogs.more').replace(
            '{count}',
            String(unreadableLogs.length - MAX_NAMES),
          ),
        );
      }
      toast({
        variant: 'warning',
        title: t('common.unreadableLogs.title'),
        description: new Intl.ListFormat(language).format(names),
        action: createOpenAction(),
        duration: 15_000,
      });
    },
    [toast, t, language, createOpenAction],
  );
};
