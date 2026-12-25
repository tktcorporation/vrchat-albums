import { ArrowRight, FolderOpen, RefreshCw } from 'lucide-react';
import { memo, useState } from 'react';
import { match, P } from 'ts-pattern';

import { cn } from '@/components/lib/utils';
import { ProgressBar } from '@/components/ui/progress';
import { trpcReact } from '@/trpc';

import { Button } from '../../../components/ui/button';
import { useAppUpdate } from '../../hooks/useAppUpdate';
import { useI18n } from '../../i18n/store';
import { SettingsGroup, SettingsItem } from './common';
import SqliteConsole from './SqliteConsole';

/**
 * 版の表示と更新の確認。
 * 版の番号を 7 回押すと、調査用の SQL コンソールを開く。
 */
const AppInfo = memo(() => {
  const { t } = useI18n();
  const { mutate: openLog } = trpcReact.openElectronLogOnExplorer.useMutation();
  const { data: appVersion } = trpcReact.settings.getAppVersion.useQuery();
  const [_clickCount, setClickCount] = useState(0);
  const [showSqlConsole, setShowSqlConsole] = useState(false);
  const update = useAppUpdate();
  /** バージョン番号クリックで隠し機能を起動する */
  const handleVersionClick = () => {
    setClickCount((prev) => {
      const newCount = prev + 1;
      if (newCount === 7) {
        setShowSqlConsole(true);
        return 0;
      }
      return newCount;
    });
  };
  const updateAction = match(update.status)
    .with(undefined, () => null)
    .with({ status: P.union('none', 'failed') }, ({ status }) => (
      <Button
        variant="secondary"
        size="sm"
        onClick={update.checkForUpdates}
        disabled={update.isChecking}
      >
        <RefreshCw
          aria-hidden
          className={cn(
            'size-4',
            update.isChecking && 'animate-spin motion-reduce:animate-none',
          )}
        />
        {status === 'failed'
          ? t('settings.info.update.retry')
          : t('settings.info.update.checkForUpdates')}
      </Button>
    ))
    .with({ status: 'available' }, () => (
      <Button size="sm" onClick={update.openDownloadPage}>
        {t('settings.info.update.openDownloadPage')}
      </Button>
    ))
    .with({ status: 'downloading' }, ({ version, percent }) => (
      <div className="flex items-center gap-3 text-sm tabular-nums">
        <ProgressBar
          label={t('settings.info.update.downloading').replace(
            '{version}',
            version,
          )}
          value={percent}
          className="w-32"
        />
        <span aria-hidden className="w-9 text-right">
          {percent}%
        </span>
      </div>
    ))
    .with({ status: 'downloaded' }, () => (
      <Button
        size="sm"
        onClick={update.restartToUpdate}
        disabled={update.isInstalling}
      >
        {t('settings.info.update.restartToUpdate')}
      </Button>
    ))
    .exhaustive();
  const newVersion =
    update.status && update.status.status !== 'none'
      ? update.status.version
      : null;
  const message = match(update)
    .with(
      { status: { status: P.union('none', 'failed') }, isChecking: true },
      () => ({ text: t('settings.info.update.checking'), isError: false }),
    )
    .with({ status: { status: 'failed' } }, () => ({
      text: t('settings.info.update.downloadFailed'),
      isError: true,
    }))
    .with({ status: { status: 'none' }, checkOutcome: 'failed' }, () => ({
      text: t('settings.info.update.checkFailed'),
      isError: true,
    }))
    .with({ status: { status: 'none' }, checkOutcome: 'upToDate' }, () => ({
      text: t('settings.info.update.upToDate'),
      isError: false,
    }))
    .otherwise(() => null);

  return (
    <SettingsGroup>
      <div className="flex min-h-18 items-center justify-between gap-6 px-4 py-3">
        <div>
          <div className="font-semibold">VRChat Albums</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <button
              type="button"
              className="cursor-default rounded-item focus-visible:outline-2 focus-visible:outline-ring"
              onClick={handleVersionClick}
            >
              {appVersion}
            </button>
            {newVersion && (
              <>
                <ArrowRight aria-hidden className="size-3" />
                <span className="text-foreground">{newVersion}</span>
              </>
            )}
            <span
              role="status"
              className={cn('ml-1.5', message?.isError && 'text-destructive')}
            >
              {message?.text}
            </span>
          </div>
        </div>
        {updateAction}
      </div>
      <SettingsItem label={t('settings.info.openLog')}>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label={t('settings.info.openLog')}
          title={t('settings.info.openLog')}
          onClick={() => openLog()}
        >
          <FolderOpen aria-hidden className="size-4" />
        </Button>
      </SettingsItem>

      <SqliteConsole
        isOpen={showSqlConsole}
        onClose={() => setShowSqlConsole(false)}
      />
    </SettingsGroup>
  );
});

AppInfo.displayName = 'AppInfo';

export default AppInfo;
