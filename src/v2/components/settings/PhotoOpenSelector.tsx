import { SegmentedControl } from '@/components/ui/segmented-control';

import { useI18n } from '../../i18n/store';
import {
  type PhotoOpenMode,
  usePhotoOpenMode,
} from '../../stores/photoOpenMode';
import { SettingsItem } from './common';

/** 一覧の写真を押したときに開くものを選ぶ行 */
const PhotoOpenSelector = () => {
  const { t } = useI18n();
  const { openMode, setOpenMode } = usePhotoOpenMode();
  const options: { value: PhotoOpenMode; label: string }[] = [
    { value: 'viewer', label: t('settings.photoOpen.viewer') },
    { value: 'system', label: t('settings.photoOpen.system') },
  ];
  return (
    <SettingsItem label={t('settings.photoOpen.title')}>
      <SegmentedControl
        label={t('settings.photoOpen.title')}
        value={openMode}
        options={options}
        onValueChange={setOpenMode}
      />
    </SettingsItem>
  );
};

export default PhotoOpenSelector;
