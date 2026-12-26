import { ArrowUpRight, Copy } from 'lucide-react';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import { useToast } from '../../hooks/use-toast';
import { useI18n } from '../../i18n/store';
import type { VisitUrls } from '../../utils/vrchatUrls';

/**
 * 訪問したワールドとインスタンスの公式ページ。1 行に 1 つずつ、名前を押すと開き、右端でコピーする。
 * どちらの URL を扱っているかは、行の名前で分かるようにする。
 */
export const VisitLinks = ({
  urls,
  onError,
  className,
}: {
  urls: VisitUrls;
  /** 失敗を画面に出す処理。一覧のウィンドウには処理本体からの通知が届くので要らない */
  onError?: (error: unknown) => void;
  className?: string;
}) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const openUrl = trpcReact.electronUtil.openUrlInDefaultBrowser.useMutation({
    onError,
  });
  const copyText = trpcReact.electronUtil.copyTextToClipboard.useMutation({
    onSuccess: () => toast({ title: t('locationHeader.copied') }),
    onError,
  });
  const links = [
    {
      url: urls.world,
      name: t('visit.world'),
      copyLabel: t('visit.copyWorldUrl'),
    },
    {
      url: urls.instance,
      name: t('visit.instance'),
      copyLabel: t('visit.copyInstanceUrl'),
    },
  ];

  return (
    <ul className={cn('flex flex-col', className)}>
      {links.map(
        ({ url, name, copyLabel }) =>
          url && (
            <li key={name} className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="min-w-0 flex-1 justify-start"
                title={url}
                onClick={() => openUrl.mutate(url)}
              >
                {name}
                <ArrowUpRight
                  aria-hidden
                  className="size-4 text-muted-foreground"
                />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={copyLabel}
                title={copyLabel}
                onClick={() => copyText.mutate(url)}
              >
                <Copy aria-hidden className="size-4" />
              </Button>
            </li>
          ),
      )}
    </ul>
  );
};
