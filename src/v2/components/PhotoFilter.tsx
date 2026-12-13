import { Check, ListFilter } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { useI18n } from '../i18n/store';

/** 写真のない訪問を一時的に隠す。検索条件とは独立に切り替えられる。 */
export function PhotoFilter({
  active,
  onChange,
}: {
  active: boolean;
  onChange: (active: boolean) => void;
}) {
  const { t } = useI18n();
  const Icon = active ? Check : ListFilter;
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-pressed={active}
      onClick={() => onChange(!active)}
      className="h-8 gap-1.5 rounded-full px-3 text-xs aria-pressed:bg-primary/15 aria-pressed:text-foreground"
    >
      <Icon className="size-4" aria-hidden />
      {t('common.photosOnly')}
    </Button>
  );
}
