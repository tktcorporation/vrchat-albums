import {
  Copy,
  Download,
  Minus,
  RefreshCw,
  Settings,
  Square,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

import { trpcReact as trpc } from '../../trpc';
import { RELEASES_LATEST_URL } from '../constants/externalLinks';
import { ICON_SIZE } from '../constants/ui';
import type { UseLoadingStateResult } from '../hooks/useLoadingState';
import { LOG_SYNC_MODE, useLogSync } from '../hooks/useLogSync';
import { useI18n } from '../i18n/store';
import SearchCombobox from './SearchCombobox';

interface AppHeaderProps {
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

/** ウィンドウを最小化する */
const handleMinimize = () => {
  window.Main?.Minimize();
};

/** ウィンドウを最大化する */
const handleMaximize = () => {
  window.Main?.Maximize();
};

/** アプリケーションを終了する */
const handleClose = () => {
  window.Main?.Close();
};

/**
 * ウィンドウ操作ボタン、検索機能、ギャラリー操作を統合したアプリヘッダー。
 * スペース効率を重視した統合設計。
 */
export const AppHeader: React.FC<AppHeaderProps> = ({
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

  return (
    <div
      className="album-toolbar relative z-20 flex shrink-0 items-center justify-between px-2 select-none font-visit [&_svg]:stroke-[1.6]"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      onDoubleClick={handleMaximize}
    >
      {/* 左側: ギャラリーコントロール */}
      <div
        className="flex items-center gap-1 flex-shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {showGalleryControls &&
          (isMultiSelectMode ? (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onClearSelection}
                aria-label={t('common.close')}
              >
                <X className={ICON_SIZE.sm.class} />
              </Button>
              <span className="text-xs font-medium px-2">
                {selectedPhotoCount}件
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onCopySelected}
                disabled={!onCopySelected}
                title={t('common.contextMenu.copyPhotoData')}
              >
                <Copy className={ICON_SIZE.sm.class} />
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onOpenSettings}
                aria-label={t('common.settings')}
                title={t('common.settings')}
              >
                <Settings className={ICON_SIZE.sm.class} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void handleRefresh()}
                disabled={loadingState?.isRefreshing ?? isSyncing}
                title={t('common.refresh')}
              >
                <RefreshCw
                  className={`${ICON_SIZE.sm.class} ${
                    loadingState?.isRefreshing ? 'animate-spin' : ''
                  }`}
                />
              </Button>
            </>
          ))}
      </div>

      {/* 中央: 検索バー */}
      {showGalleryControls && setSearchQuery && (
        <div
          className="flex-1 min-w-0 max-w-md mx-4"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <SearchCombobox searchQuery={searchQuery} onSearch={setSearchQuery} />
        </div>
      )}

      {/* 右側: ウィンドウ操作ボタン */}
      <div
        className="flex items-center gap-1 flex-shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {updateDownloaded && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => quitAndInstall.mutate()}
            className="hover:bg-success/15 text-success/70 hover:text-success"
            title={t('settings.info.update.installUpdate')}
          >
            <Download className={ICON_SIZE.sm.class} />
          </Button>
        )}
        {manualUpdateVersion && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openUrl.mutate(RELEASES_LATEST_URL)}
            className="hover:bg-success/15 text-success/70 hover:text-success"
            title={t('settings.info.update.availableOpenDownloadPage').replace(
              '{version}',
              manualUpdateVersion,
            )}
          >
            <Download className={ICON_SIZE.sm.class} />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={handleMinimize}
          className="hover:bg-accent text-muted-foreground hover:text-foreground"
        >
          <Minus className={ICON_SIZE.sm.class} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={handleMaximize}
          className="hover:bg-accent text-muted-foreground hover:text-foreground"
        >
          <Square className={ICON_SIZE.sm.class} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={handleClose}
          className="hover:bg-destructive/80 text-muted-foreground hover:text-white"
        >
          <X className={ICON_SIZE.sm.class} />
        </Button>
      </div>
    </div>
  );
};
