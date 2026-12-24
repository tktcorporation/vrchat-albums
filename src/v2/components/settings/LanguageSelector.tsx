import { SegmentedControl } from '@/components/ui/segmented-control';

import { useI18n } from '../../i18n/store';
import type { Language } from '../../i18n/types';
import { SettingsItem } from './common';

const languages: { value: Language; label: string }[] = [
  { value: 'ja', label: '日本語' },
  { value: 'en', label: 'English' },
];

/** いまの言語を読めない人も見つけられるよう、見出しは両方の言語で出す。 */
const LABEL = '言語 / Language';
/** 画面の言語を選ぶ行 */
const LanguageSelector = () => {
  const { language, setLanguage } = useI18n();
  return (
    <SettingsItem label={LABEL}>
      <SegmentedControl
        label={LABEL}
        value={language}
        options={languages}
        onValueChange={setLanguage}
      />
    </SettingsItem>
  );
};

export default LanguageSelector;
