import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { trpcReact } from '@/trpc';

import { useInitProgress } from '../../hooks/useInitProgress';
import { LOG_SYNC_MODE, useLogSync } from '../../hooks/useLogSync';
import { useVRChatPhotoExtraDirList } from '../../hooks/useVRChatPhotoExtraDirList';
import { useI18n } from '../../i18n/store';
import {
  SettingsField,
  SettingsGroup,
  SettingsItem,
  SettingsPathInput,
} from './common';

interface PathSettingsProps {
  showRefreshAll: boolean;
  onContinue?: () => void;
}

/**
 * VRChat のログ・写真フォルダを設定する画面。
 * データソース変更時のリフレッシュ処理もここから行われる。
 */
const PathSettingsComponent = memo((props: PathSettingsProps) => {
  const { showRefreshAll, onContinue } = props;
  const { t } = useI18n();

  // 進捗情報を購読
  const {
    stage: progressStage,
    overallProgress,
    details: progressDetails,
    reset: resetProgress,
  } = useInitProgress();
  const progressMessage = progressStage
    ? t(`initProgress.stage.${progressStage}`)
    : '';

  // ログ同期フックを使用
  const { sync: syncLogs, isLoading: isRefreshing } = useLogSync({
    onSuccess: () => {
      console.log('Log sync completed successfully');
    },
    onError: (error) => {
      console.error('Failed to sync logs:', error);
    },
  });

  // Photo directory queries and mutations
  const { data: photoDir, refetch: refetchPhotoDir } =
    trpcReact.vrchatPhoto.getVRChatPhotoDirPath.useQuery();
  const setPhotoDirectoryMutation =
    trpcReact.vrchatPhoto.setVRChatPhotoDirPathToSettingStore.useMutation();
  const setPhotoPathDirectlyMutation =
    trpcReact.vrchatPhoto.setVRChatPhotoDirPathDirectly.useMutation();

  const [extraDirs, setExtraDirs] = useVRChatPhotoExtraDirList();
  const showOpenDialogMutation = trpcReact.showOpenDialog.useMutation();

  // Log file queries and mutations
  const { data: logFilesDir, refetch: refetchLogFilesDir } =
    trpcReact.getVRChatLogFilesDir.useQuery();
  const setLogPathMutation =
    trpcReact.setVRChatLogFilesDirByDialog.useMutation();
  const setLogPathDirectlyMutation =
    trpcReact.setVRChatLogFilePath.useMutation();

  const [logInputValue, setLogInputValue] = useState('');
  const [isLogPathManuallyChanged, setIsLogPathManuallyChanged] =
    useState(false);

  const [photoInputValue, setPhotoInputValue] = useState('');
  const [isPhotoPathManuallyChanged, setIsPhotoPathManuallyChanged] =
    useState(false);

  useEffect(() => {
    if (logFilesDir?.path) {
      setLogInputValue(logFilesDir.path);
    } else {
      setLogInputValue('');
    }
    setIsLogPathManuallyChanged(false);
  }, [logFilesDir?.path]);

  useEffect(() => {
    if (photoDir?.value) {
      setPhotoInputValue(photoDir.value);
    } else {
      setPhotoInputValue('');
    }
    setIsPhotoPathManuallyChanged(false);
  }, [photoDir?.value]);

  const handleBrowsePhotoDirectory = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const result = await setPhotoDirectoryMutation.mutateAsync();
      if (result) {
        await refetchPhotoDir();
      }
    } catch (error) {
      console.error('Failed to browse photo directory:', error);
    }
  };

  const handleBrowseLogFile = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const result = await setLogPathMutation.mutateAsync();
      if (result) {
        await refetchLogFilesDir();
        setIsLogPathManuallyChanged(false);
      }
    } catch (error) {
      console.error('Failed to browse log file:', error);
    }
  };

  const handleLogInputChange = (value: string) => {
    setLogPathDirectlyMutation.reset();
    setLogInputValue(value);
    setIsLogPathManuallyChanged(value !== (logFilesDir?.path ?? ''));
  };

  const handleLogPathSave = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const saved = await setLogPathDirectlyMutation.mutateAsync(logInputValue);
      if (saved) {
        await refetchLogFilesDir();
        setIsLogPathManuallyChanged(false);
      }
    } catch (error) {
      console.error('Failed to save log path:', error);
    }
  };

  const handlePhotoInputChange = (value: string) => {
    setPhotoPathDirectlyMutation.reset();
    setPhotoInputValue(value);
    setIsPhotoPathManuallyChanged(value !== (photoDir?.value ?? ''));
  };

  const handlePhotoPathSave = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const saved =
        await setPhotoPathDirectlyMutation.mutateAsync(photoInputValue);
      if (saved) {
        await refetchPhotoDir();
        setIsPhotoPathManuallyChanged(false);
      }
    } catch (error) {
      console.error('Failed to save photo path:', error);
    }
  };

  const handleRefreshAll = async () => {
    if (!isRefreshing) {
      // 前回の同期の「完了 100%」を残したまま新しい同期の表示を始めない
      resetProgress();
      await syncLogs(LOG_SYNC_MODE.FULL);
    }
  };

  const handleBrowseExtraDirectory = async () => {
    const result = await showOpenDialogMutation.mutateAsync({
      properties: ['openDirectory'],
    });
    if (!result.canceled && result.filePaths.length > 0) {
      setExtraDirs([...extraDirs, result.filePaths[0]]);
    }
  };

  const handleRemoveExtraDirectory = (index: number) => {
    const newDirs = [...extraDirs];
    newDirs.splice(index, 1);
    setExtraDirs(newDirs);
  };

  const photoError =
    setPhotoPathDirectlyMutation.data === false ||
    setPhotoPathDirectlyMutation.isError;
  const logError =
    setLogPathDirectlyMutation.data === false ||
    setLogPathDirectlyMutation.isError;
  const busy =
    setPhotoPathDirectlyMutation.isPending ||
    setLogPathDirectlyMutation.isPending ||
    setPhotoDirectoryMutation.isPending ||
    setLogPathMutation.isPending;
  const logValidationErrorMessage = match(logFilesDir?.error ?? null)
    .with('logFilesNotFound', () => t('settings.paths.noLogs'))
    .with('logFileDirNotFound', () => t('settings.paths.invalid'))
    .with(null, () => null)
    .exhaustive();

  return (
    <div className="space-y-7">
      {onContinue && (
        <h2 className="text-2xl font-bold tracking-tight">
          {t('settings.paths.setup')}
        </h2>
      )}
      <SettingsPathInput
        label={t('settings.paths.photoDirectory')}
        value={photoInputValue}
        onChange={handlePhotoInputChange}
        onBrowse={() => void handleBrowsePhotoDirectory()}
        onRevert={() => handlePhotoInputChange(photoDir?.value ?? '')}
        revertLabel={t('settings.paths.revert')}
        onSave={() => void handlePhotoPathSave()}
        isManuallyChanged={isPhotoPathManuallyChanged}
        disabled={busy}
        error={photoError ? t('settings.paths.invalid') : null}
        placeholder="/path/to/photos"
        browseLabel={`${t('settings.paths.browse')}-${t('settings.paths.photoDirectory')}`}
        saveLabel={`${t('common.submit')}-${t('settings.paths.photoDirectory')}`}
      />

      <SettingsPathInput
        label={t('settings.paths.logFile')}
        value={logInputValue}
        onChange={handleLogInputChange}
        onBrowse={() => void handleBrowseLogFile()}
        onRevert={() => handleLogInputChange(logFilesDir?.path ?? '')}
        revertLabel={t('settings.paths.revert')}
        onSave={() => void handleLogPathSave()}
        isManuallyChanged={isLogPathManuallyChanged}
        disabled={busy}
        error={
          logError
            ? t('settings.paths.invalid')
            : isLogPathManuallyChanged
              ? null
              : logValidationErrorMessage
        }
        placeholder={t('settings.paths.logExample')}
        browseLabel={`${t('settings.paths.browse')}-${t('settings.paths.logFile')}`}
        saveLabel={`${t('common.submit')}-${t('settings.paths.logFile')}`}
      />
      <SettingsField label={t('settings.paths.extraDirectoriesLabel')}>
        <div className="flex flex-col items-start gap-2">
          {extraDirs.map((dir: string, index: number) => (
            <div key={dir} className="flex w-full gap-2">
              <Input type="text" value={dir} readOnly className="flex-1" />
              <Button
                type="button"
                onClick={() => handleRemoveExtraDirectory(index)}
                aria-label={t('settings.paths.removeExtraDirectory')}
                title={t('settings.paths.removeExtraDirectory')}
                variant="secondary"
                size="icon"
                className="rounded-control"
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            onClick={() => void handleBrowseExtraDirectory()}
            aria-label={t('settings.paths.addExtraDirectory')}
            variant="secondary"
            size="sm"
          >
            <Plus aria-hidden className="size-4" />
            {t('settings.paths.addExtraDirectoryButton')}
          </Button>
        </div>
      </SettingsField>

      {onContinue && (
        <div className="flex justify-end pt-2">
          <Button
            onClick={onContinue}
            disabled={
              busy || isPhotoPathManuallyChanged || isLogPathManuallyChanged
            }
          >
            {t('settings.paths.continue')}
          </Button>
        </div>
      )}

      {showRefreshAll && (
        <SettingsGroup>
          <SettingsItem
            label={t('settings.paths.rebuild')}
            description={
              isRefreshing
                ? [
                    progressMessage || t('pullToRefresh.refreshing'),
                    progressDetails &&
                      `${progressDetails.current} / ${progressDetails.total}`,
                  ]
                    .filter(Boolean)
                    .join('  ')
                : t('settings.paths.rebuildDescription')
            }
          >
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleRefreshAll()}
              disabled={isRefreshing}
            >
              <RefreshCw
                aria-hidden
                className={cn(
                  'size-4',
                  isRefreshing && 'animate-spin motion-reduce:animate-none',
                )}
              />
              {t('settings.paths.rebuildAction')}
            </Button>
          </SettingsItem>
          {isRefreshing && (
            <div className="px-4 py-3">
              <div
                role="progressbar"
                aria-label={t('settings.paths.rebuild')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={overallProgress}
                className="h-1 overflow-hidden rounded-full bg-foreground/8"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.max(overallProgress, 5)}%` }}
                />
              </div>
            </div>
          )}
        </SettingsGroup>
      )}
    </div>
  );
});

PathSettingsComponent.displayName = 'PathSettings';

export default PathSettingsComponent;
