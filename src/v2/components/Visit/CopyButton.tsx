import { Copy } from 'lucide-react';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import { useToast } from '../../hooks/use-toast';
import { useI18n } from '../../i18n/store';

/** 文字の隣に置く、その文字にあたる内容をコピーする小さなボタン */
export const CopyButton = ({
  text,
  label,
  onError,
  className,
}: {
  text: string;
  /** 何をコピーするか。並んだボタンを見分けられるように、対象の名前を入れる */
  label: string;
  onError?: (error: unknown) => void;
  className?: string;
}) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const copyText = trpcReact.electronUtil.copyTextToClipboard.useMutation({
    onSuccess: () => toast({ title: t('locationHeader.copied') }),
    onError,
  });
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn('-my-0.5 size-6 text-muted-foreground', className)}
      aria-label={label}
      title={label}
      onClick={() => copyText.mutate(text)}
    >
      <Copy aria-hidden className="size-3.5" />
    </Button>
  );
};
