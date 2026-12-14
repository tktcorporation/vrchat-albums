import { memo } from 'react';

import { SegmentedControl } from '@/components/ui/segmented-control';

import { useI18n } from '../i18n/store';
import type { Language } from '../i18n/types';
import { SettingsSection } from './settings/common';

const languages: { value: Language; label: string }[] = [
  { value: 'ja', label: '日本語' },
  { value: 'en', label: 'English' },
];

/**
 * UI の表示言語を選択するコンポーネント。
 * SettingsModal の言語タブとして表示される。
 */
const LanguageSelector = memo(() => {
  const { language, setLanguage } = useI18n();

  return (
    <SettingsSection title="Language / 言語">
      <SegmentedControl
        label="Language / 言語"
        value={language}
        options={languages}
        onValueChange={setLanguage}
      />
    </SettingsSection>
  );
});

LanguageSelector.displayName = 'LanguageSelector';

export default LanguageSelector;
