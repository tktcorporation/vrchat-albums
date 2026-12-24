import { Folder, Info, LayoutGrid, Power, Save } from 'lucide-react';
import { type ComponentType, useState } from 'react';

import { Button } from '@/components/ui/button';

import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '../../../components/ui/dialog';
import { useI18n } from '../../i18n/store';
import AppInfo from './AppInfo';
import { SettingsGroup } from './common';
import DataExport from './DataExport';
import DataImport from './DataImport';
import LanguageSelector from './LanguageSelector';
import LayoutSelector from './LayoutSelector';
import LicenseInfo from './LicenseInfo';
import PathSettings from './PathSettings';
import PhotoOpenSelector from './PhotoOpenSelector';
import SystemSettings from './SystemSettings';
import ThemeSelector from './ThemeSelector';

export type SettingsTab = 'display' | 'folders' | 'startup' | 'data' | 'about';

const DisplayTab = () => (
  <>
    <LayoutSelector />
    <SettingsGroup>
      <PhotoOpenSelector />
      <ThemeSelector />
      <LanguageSelector />
    </SettingsGroup>
  </>
);

const FoldersTab = () => <PathSettings showRefreshAll />;
const DataTab = () => (
  <>
    <DataExport />
    <DataImport />
  </>
);

const AboutTab = () => (
  <>
    <AppInfo />
    <LicenseInfo />
  </>
);

const TABS: {
  id: SettingsTab;
  icon: ComponentType<{ className?: string }>;
  component: ComponentType;
}[] = [
  { id: 'display', icon: LayoutGrid, component: DisplayTab },
  { id: 'folders', icon: Folder, component: FoldersTab },
  { id: 'startup', icon: Power, component: SystemSettings },
  { id: 'data', icon: Save, component: DataTab },
  { id: 'about', icon: Info, component: AboutTab },
];

/** 設定の画面。左で分類を選び、右で項目を変える。変更はその場で効く。 */
const SettingsModal = ({
  initialTab = 'display',
  onClose,
}: {
  initialTab?: SettingsTab;
  onClose: () => void;
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const { component: ActiveTab } =
    TABS.find(({ id }) => id === activeTab) ?? TABS[0];

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent
        closeLabel={t('common.close')}
        aria-describedby={undefined}
        className="h-[min(42rem,88vh)] w-[min(52rem,100svw-2rem)] grid-cols-[12.5rem_minmax(0,1fr)] overflow-hidden p-0"
      >
        <div className="flex flex-col gap-4 overflow-y-auto bg-foreground/3 px-3 py-5">
          <DialogTitle className="px-3 text-lg">
            {t('common.settings')}
          </DialogTitle>
          <nav
            className="flex flex-col gap-0.5"
            aria-label={t('common.settings')}
          >
            {TABS.map(({ id, icon: Icon }) => (
              <Button
                key={id}
                variant="navigation"
                size="sm"
                type="button"
                className="gap-2.5"
                onClick={() => setActiveTab(id)}
                aria-current={activeTab === id ? 'page' : undefined}
              >
                <Icon aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{t(`settings.tabs.${id}`)}</span>
              </Button>
            ))}
          </nav>
        </div>
        <div
          key={activeTab}
          className="min-h-0 space-y-8 overflow-y-auto px-8 pt-6 pb-8"
        >
          <h2 className="text-lg leading-none font-semibold tracking-tight">
            {t(`settings.tabs.${activeTab}`)}
          </h2>
          <ActiveTab />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SettingsModal;
