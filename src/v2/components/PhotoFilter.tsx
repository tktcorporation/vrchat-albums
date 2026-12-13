import { Switch } from '@/components/ui/switch';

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
  return (
    <label className="flex h-8 cursor-pointer items-center gap-2 px-2 text-xs">
      {t('common.photosOnly')}
      <Switch
        checked={active}
        onCheckedChange={onChange}
        aria-label={t('common.photosOnly')}
      />
    </label>
  );
}
