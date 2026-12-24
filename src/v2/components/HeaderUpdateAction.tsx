import { ArrowDown, CircleAlert, Download, RefreshCw } from 'lucide-react';
import { match } from 'ts-pattern';

import { Button } from '@/components/ui/button';
import { ProgressRing } from '@/components/ui/progress';

import { useAppUpdate } from '../hooks/useAppUpdate';
import { useI18n } from '../i18n/store';
import { ToolbarButton } from './ToolbarButton';

/**
 * 操作バーに出す、アプリの更新の状態。新しい版が見つかるまでは何も出さない。
 * ダウンロードの輪は、終わると同じ場所で再起動のボタンに変わる。
 */
export const HeaderUpdateAction = () => {
  const { t } = useI18n();
  const update = useAppUpdate();

  return match(update.status)
    .with(undefined, { status: 'none' }, () => null)
    .with({ status: 'available' }, ({ version }) => (
      <ToolbarButton
        label={t('settings.info.update.availableOpenDownloadPage').replace(
          '{version}',
          version,
        )}
        onClick={update.openDownloadPage}
        className="text-success hover:text-success"
      >
        <Download />
      </ToolbarButton>
    ))
    .with({ status: 'downloading' }, ({ version, percent }) => (
      <ProgressRing
        label={t('settings.info.update.downloading').replace(
          '{version}',
          version,
        )}
        value={percent}
      >
        <ArrowDown aria-hidden />
      </ProgressRing>
    ))
    .with({ status: 'downloaded' }, ({ version }) => (
      <Button
        size="sm"
        className="mx-1 h-tool"
        title={version}
        onClick={update.restartToUpdate}
        disabled={update.isInstalling}
      >
        {t('settings.info.update.restartToUpdate')}
      </Button>
    ))
    .with({ status: 'failed' }, () => (
      <ToolbarButton
        label={`${t('settings.info.update.downloadFailed')}\n${t('settings.info.update.retry')}`}
        onClick={update.checkForUpdates}
        disabled={update.isChecking}
        className="text-destructive hover:text-destructive"
      >
        {update.isChecking ? (
          <RefreshCw className="animate-spin motion-reduce:animate-none" />
        ) : (
          <CircleAlert />
        )}
      </ToolbarButton>
    ))
    .exhaustive();
};
