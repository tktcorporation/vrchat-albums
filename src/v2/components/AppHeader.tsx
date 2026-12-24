import { Copy, Download, RefreshCw, Settings, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';

import { trpcReact as trpc } from '../../trpc';
import { RELEASES_LATEST_URL } from '../constants/externalLinks';
import type { UseLoadingStateResult } from '../hooks/useLoadingState';
import { LOG_SYNC_MODE, useLogSync } from '../hooks/useLogSync';
import { useI18n } from '../i18n/store';
import { isMac } from '../lib/platform';
import SearchCombobox from './SearchCombobox';
import {
  maximizeOnDoubleClick,
  ToolbarButton,
  WindowButtons,
} from './ToolbarButton';

interface AppHeaderProps {
  /** 一覧の上端にある月 */
  title?: string;
  searchQuery?: string;
  setSearchQuery?: (query: string, type?: 'world' | 'player') => void;
  onOpenSettings?: () => void;
  selectedPhotoCount?: number;
  onClearSelection?: () => void;
  isMultiSelectMode?: boolean;
  onCopySelected?: () => void;
  loadingState?: Pick<
    UseLoadingStateResult,
    'isRefreshing' | 'startRefreshing' | 'finishRefreshing'
  >;
  showGalleryControls?: boolean;
}

/**
 * 窓の上端の操作バー。いま見ている月・検索・設定と、窓の操作を 1 段にまとめる。
 */
export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  searchQuery = '',
  setSearchQuery,
  onOpenSettings,
  selectedPhotoCount = 0,
  onClearSelection,
  isMultiSelectMode = false,
  onCopySelected,
  loadingState,
  showGalleryControls = false,
}) => {
  const { t } = useI18n();
  const [updateDownloaded, setUpdateDownloaded] = useState(false);

  const { data: updateStatus } = trpc.updater.getUpdateStatus.useQuery(
    undefined,
    {
      refetchInterval: 1000 * 60 * 60 * 24 * 2,
    },
  );

  const quitAndInstall = trpc.updater.quitAndInstall.useMutation();
  const openUrl = trpc.electronUtil.openUrlInDefaultBrowser.useMutation();

  // 自動インストールできない環境では、新バージョンを配布ページへの誘導で知らせる
  const manualUpdateVersion =
    updateStatus && !updateStatus.canAutoInstall
      ? updateStatus.availableVersion
      : null;

  const { sync: syncLogs, isLoading: isSyncing } = useLogSync({
    onSuccess: () => {
      loadingState?.finishRefreshing();
    },
    onError: (error) => {
      console.error('Failed to sync logs:', error);
      loadingState?.finishRefreshing();
    },
  });

  useEffect(() => {
    if (updateStatus) {
      setUpdateDownloaded(updateStatus.updateDownloaded);
    }
  }, [updateStatus]);

  /** ログ同期をトリガーしてギャラリーを更新する */
  const handleRefresh = async () => {
    if (!loadingState || loadingState.isRefreshing || isSyncing) {
      return;
    }
    loadingState.startRefreshing();
    await syncLogs(LOG_SYNC_MODE.INCREMENTAL);
  };
  const isRefreshing = loadingState?.isRefreshing ?? isSyncing;
  const updateAction = updateDownloaded
    ? {
        label: t('settings.info.update.installUpdate'),
        run: () => quitAndInstall.mutate(),
      }
    : manualUpdateVersion
      ? {
          label: t('settings.info.update.availableOpenDownloadPage').replace(
            '{version}',
            manualUpdateVersion,
          ),
          run: () => openUrl.mutate(RELEASES_LATEST_URL),
        }
      : null;

  return (
    <div
      className={cn(
        'album-toolbar window-rim window-drag relative z-20 flex shrink-0 items-center gap-3 pr-2 font-visit select-none',
        isMac ? 'pl-23' : 'pl-6',
      )}
      onDoubleClick={maximizeOnDoubleClick}
    >
      {showGalleryControls && isMultiSelectMode ? (
        <div className="window-no-drag -ml-2.5 flex min-w-0 flex-1 items-center gap-1">
          <ToolbarButton label={t('common.close')} onClick={onClearSelection}>
            <X />
          </ToolbarButton>
          <span className="px-1.5 text-base font-semibold tabular-nums">
            {t('gallery.selectedCount').replace(
              '{count}',
              String(selectedPhotoCount),
            )}
          </span>
          <Button
            variant="secondary"
            size="sm"
            className="ml-2 h-tool"
            onClick={onCopySelected}
            disabled={!onCopySelected || selectedPhotoCount === 0}
          >
            <Copy aria-hidden className="size-4" />
            {t('common.copy')}
          </Button>
        </div>
      ) : (
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight tabular-nums">
          {title}
        </h1>
      )}

      {showGalleryControls && setSearchQuery && (
        <div className="window-no-drag w-64 min-w-32 shrink">
          <SearchCombobox searchQuery={searchQuery} onSearch={setSearchQuery} />
        </div>
      )}

      <div className="window-no-drag flex shrink-0 items-center gap-0.5">
        {updateAction && (
          <ToolbarButton
            label={updateAction.label}
            onClick={updateAction.run}
            className="text-success hover:text-success"
          >
            <Download />
          </ToolbarButton>
        )}
        {showGalleryControls && (
          <>
            <ToolbarButton
              label={t('common.refresh')}
              onClick={() => void handleRefresh()}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={
                  isRefreshing ? 'animate-spin motion-reduce:animate-none' : ''
                }
              />
            </ToolbarButton>
            <ToolbarButton
              label={t('common.settings')}
              onClick={() => onOpenSettings?.()}
            >
              <Settings />
            </ToolbarButton>
          </>
        )}
        <WindowButtons className="ml-3" />
      </div>
    </div>
  );
};
