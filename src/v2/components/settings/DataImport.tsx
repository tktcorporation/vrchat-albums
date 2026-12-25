import { format } from 'date-fns';
import { FileDown, Undo2 } from 'lucide-react';
import type React from 'react';
import { memo, useState } from 'react';

import { cn } from '@/components/lib/utils';
import { invalidatePhotoGalleryQueries } from '@/queryClient';
import { trpcClient, trpcReact } from '@/trpc';

import { Button } from '../../../components/ui/button';
import { useToast } from '../../hooks/use-toast';
import { useI18n } from '../../i18n/store';
import { SettingsGroup, SettingsItem, SettingsSection } from './common';

/**
 * Cross-platform helper to extract filename from path
 * Handles both forward slashes (Unix/Mac) and backslashes (Windows)
 */
const getFilenameFromPath = (filePath: string): string => {
  // Split by both forward slashes and backslashes
  const parts = filePath.split(/[/\\]/);
  const filename = parts.at(-1);
  // 空文字の場合（パスがセパレータで終わる場合）、手前のパーツを返す
  if (filename) {
    return filename;
  }
  const parent = parts.at(-2);
  if (parent) {
    return parent;
  }
  return filePath;
};

/** 書き出した記録を取り込む。取り込みは履歴から元に戻せる。 */
const DataImport = memo(() => {
  const { t } = useI18n();
  const { toast } = useToast();
  const utils = trpcReact.useUtils();
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  // インポート履歴を取得
  const {
    data: importHistory,
    isLoading: isLoadingHistory,
    error: historyError,
    refetch: refetchHistory,
  } = trpcReact.vrchatLog.getImportBackupHistory.useQuery();
  // ファイル選択
  const selectFiles = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const filePaths = await trpcClient.electronUtil.openGetFileDialog.query([
        'openFile',
        'multiSelections',
      ]);

      if (filePaths && filePaths.length > 0) {
        setSelectedPaths(filePaths);
      }
    } catch (error) {
      console.error('Failed to select files:', error);
      toast({
        title: t('settings.import.selectFailed'),
        variant: 'destructive',
      });
    }
  };
  // ディレクトリ選択
  const selectDirectory = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const dirPath = await trpcClient.electronUtil.openGetDirDialog.query();

      if (dirPath) {
        setSelectedPaths([dirPath]);
      }
    } catch (error) {
      console.error('Failed to select directory:', error);
      toast({
        title: t('settings.import.selectFailed'),
        variant: 'destructive',
      });
    }
  };
  // ドラッグ&ドロップハンドラ
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const files = [...e.dataTransfer.files];
    // ディスク上に実体の無いもの（ブラウザから落とした画像など）は空文字になる。
    const filePaths = files.flatMap(
      (file) => window.Main?.getPathForFile(file) || [],
    );

    if (filePaths.length === 0) {
      return;
    }

    setSelectedPaths(filePaths);
  };
  // 途中で失敗しても一部は変わっているので、結果にかかわらず読み直す
  const refreshAfterChange = () => {
    void refetchHistory();
    void invalidatePhotoGalleryQueries(utils);
    void utils.logInfo.invalidate();
  };
  // インポート実行
  const { mutate: importFiles, isPending: isImporting } =
    trpcReact.vrchatLog.importLogStoreFiles.useMutation({
      onSettled: refreshAfterChange,
      onSuccess: (result) => {
        toast({
          title: t('settings.import.done'),
          description: t('settings.import.lines').replace(
            '{count}',
            result.importedData.totalLines.toLocaleString(),
          ),
          duration: 5000,
        });
        setSelectedPaths([]);
      },
      onError: (error) => {
        toast({
          title: t('settings.import.failed'),
          description: error.message,
          variant: 'destructive',
          duration: 8000,
        });
      },
    });
  // ロールバック実行
  const { mutate: rollbackToBackup, isPending: isRollingBack } =
    trpcReact.vrchatLog.rollbackToBackup.useMutation({
      onSettled: refreshAfterChange,
      onSuccess: () => {
        toast({
          title: t('settings.import.rollbackDone'),
        });
      },
      onError: (error) => {
        toast({
          title: t('settings.import.rollbackFailed'),
          description: error.message,
          variant: 'destructive',
          duration: 8000,
        });
      },
    });
  const handleImport = () => {
    importFiles({ filePaths: selectedPaths });
  };
  const isBusy = isImporting || isRollingBack;

  return (
    <>
      <SettingsSection title={t('settings.import.title')}>
        <div
          role="group"
          aria-label={t('settings.import.title')}
          className={cn(
            'flex flex-col items-center gap-3 rounded-panel bg-foreground/4 px-6 py-7 text-center transition-colors duration-150',
            isDragOver && 'bg-ring/10 ring-2 ring-ring ring-inset',
          )}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {selectedPaths.length === 0 ? (
            <>
              <FileDown
                aria-hidden
                className="size-7 text-muted-foreground"
                strokeWidth={1.4}
              />
              <p className="text-sm text-muted-foreground">
                {t('settings.import.drop')}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void selectFiles()}
                >
                  {t('settings.import.selectFiles')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void selectDirectory()}
                >
                  {t('settings.import.selectFolder')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <ul className="max-h-32 w-full overflow-y-auto text-left text-sm">
                {selectedPaths.map((pathItem) => (
                  <li
                    key={pathItem}
                    title={pathItem}
                    className="truncate py-0.5"
                  >
                    {getFilenameFromPath(pathItem)}
                  </li>
                ))}
              </ul>
              <div className="flex gap-2 self-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setSelectedPaths([])}
                >
                  {t('settings.import.clear')}
                </Button>
                <Button size="sm" onClick={handleImport} disabled={isBusy}>
                  {isImporting
                    ? t('settings.import.running')
                    : t('settings.import.run')}
                </Button>
              </div>
            </>
          )}
        </div>
      </SettingsSection>

      {historyError ? (
        // 権限不足などで履歴を読めないとき、空の履歴と誤認させない
        <p role="alert" className="text-sm text-destructive">
          {t('settings.import.historyLoadFailed')}
        </p>
      ) : (
        !isLoadingHistory &&
        importHistory &&
        importHistory.length > 0 && (
          <SettingsSection title={t('settings.import.history')}>
            <SettingsGroup>
              {importHistory.map((backup) => (
                <SettingsItem
                  key={backup.id}
                  label={format(
                    new Date(backup.importTimestamp),
                    'yyyy/M/d H:mm',
                  )}
                  description={[
                    backup.sourceFiles
                      .map((file) => getFilenameFromPath(file))
                      .join(', '),
                    t('settings.import.lines').replace(
                      '{count}',
                      backup.totalLogLines.toLocaleString(),
                    ),
                  ]
                    .filter(Boolean)
                    .join('  ')}
                >
                  {backup.undoable && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => rollbackToBackup({ backupId: backup.id })}
                      disabled={isBusy}
                    >
                      <Undo2 aria-hidden className="size-4" />
                      {t('settings.import.rollback')}
                    </Button>
                  )}
                  {backup.status === 'rolled_back' && (
                    <span className="text-sm text-muted-foreground">
                      {t('settings.import.rolledBack')}
                    </span>
                  )}
                </SettingsItem>
              ))}
            </SettingsGroup>
          </SettingsSection>
        )
      )}
    </>
  );
});

DataImport.displayName = 'DataImport';

export default DataImport;
