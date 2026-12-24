import { SegmentedControl } from '@/components/ui/segmented-control';

import { useTheme } from '../../hooks/useTheme';
import { useI18n } from '../../i18n/store';
import type { Theme } from '../../utils/theme';
import { SettingsItem } from './common';

/** 明るい・暗い・システムに合わせる、を選ぶ行 */
const ThemeSelector = () => {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();

  const themeOptions: { value: Theme; label: string }[] = [
    { value: 'system', label: t('settings.theme.system') },
    { value: 'light', label: t('settings.theme.light') },
    { value: 'dark', label: t('settings.theme.dark') },
  ];

  return (
    <SettingsItem label={t('settings.theme.title')}>
      <SegmentedControl
        label={t('settings.theme.title')}
        value={theme}
        options={themeOptions}
        onValueChange={setTheme}
      />
    </SettingsItem>
  );
};

export default ThemeSelector;
