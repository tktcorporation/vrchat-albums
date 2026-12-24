import { memo } from 'react';

import { SegmentedControl } from '@/components/ui/segmented-control';

import { useTheme } from '../../hooks/useTheme';
import { useI18n } from '../../i18n/store';
import type { Theme } from '../../utils/theme';
import { SettingsSection } from './common';

/**
 * テーマをシステム・ダーク・ライトから選択する UI。
 * SettingsModal のテーマタブで利用される。
 *
 * 「余白で語る」方針: アイコンを置かず、ラベルと選択状態のトーン差だけで構成する。
 */
const ThemeSelector = memo(() => {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();

  const themeOptions: { value: Theme; label: string }[] = [
    { value: 'system', label: t('settings.theme.system') },
    { value: 'dark', label: t('settings.theme.dark') },
    { value: 'light', label: t('settings.theme.light') },
  ];

  return (
    <SettingsSection title={t('settings.theme.title')}>
      <SegmentedControl
        label={t('settings.theme.title')}
        value={theme}
        options={themeOptions}
        onValueChange={setTheme}
      />
    </SettingsSection>
  );
});

ThemeSelector.displayName = 'ThemeSelector';

export default ThemeSelector;
