import { FolderOpen } from 'lucide-react';
import { memo, useEffect, useState } from 'react';

import { SegmentedControl } from '@/components/ui/segmented-control';
import { trpcClient, trpcReact } from '@/trpc';

import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { useToast } from '../../hooks/use-toast';
import { useI18n } from '../../i18n/store';
import { SettingsGroup, SettingsItem, SettingsSection } from './common';

type PeriodPreset = 'all' | 'recent3months' | 'custom';

/** 訪問の記録をファイルへ書き出す。 */
const DataExport = memo(() => {
  const { t } = useI18n();
  const { toast } = useToast();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [outputPath, setOutputPath] = useState('');
  const [selectedPreset, setSelectedPreset] = useState<PeriodPreset>('all');

  // コンポーネント初期化時にデフォルトパスを設定
  useEffect(() => {
    const setDefaultOutputPath = async () => {
      // effect-lint-allow-try-catch: React フロントエンド境界
      try {
        const downloadsPath =
          await trpcClient.electronUtil.getDownloadsPath.query();
        setOutputPath(downloadsPath);
      } catch (error) {
        console.error('Failed to get downloads path:', error);
      }
    };
    void setDefaultOutputPath();
  }, []);

  const selectOutputDir = async () => {
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const dirPath = await trpcClient.electronUtil.openGetDirDialog.query();
      if (dirPath) {
        setOutputPath(dirPath);
      }
    } catch (error) {
      console.error('Failed to select directory:', error);
    }
  };

  const { mutate: exportLogStore, isPending: isExporting } =
    trpcReact.vrchatLog.exportLogStoreData.useMutation({
      onSuccess: (result) => {
        toast({
          title: t('settings.export.done'),
          description: t('settings.export.doneDetail')
            .replace('{files}', result.exportedFiles.length.toLocaleString())
            .replace('{lines}', result.totalLogLines.toLocaleString()),
          duration: 5000,
        });
      },
      onError: (error) => {
        toast({
          title: t('settings.export.failed'),
          description: error.message,
          variant: 'destructive',
          duration: 5000,
        });
      },
    });

  const handleExport = () => {
    if (selectedPreset === 'custom') {
      if (!startDate || !endDate) {
        return;
      }

      // フロントエンドの日付をローカルタイムとして解釈
      // startDate: その日の00:00:00 (ローカルタイム)
      // endDate: その日の23:59:59.999 (ローカルタイム)
      const start = new Date(`${startDate}T00:00:00`);
      const end = new Date(`${endDate}T23:59:59.999`);

      if (start >= end) {
        toast({
          title: t('settings.export.invalidPeriod'),
          variant: 'destructive',
        });
        return;
      }

      exportLogStore({
        startDate: start,
        endDate: end,
        outputPath: outputPath || undefined,
      });
    } else if (selectedPreset === 'recent3months') {
      // 過去3ヶ月の場合
      const end = new Date();
      const start = new Date();
      start.setMonth(start.getMonth() - 3);

      exportLogStore({
        startDate: start,
        endDate: end,
        outputPath: outputPath || undefined,
      });
    } else {
      // 全期間指定の場合は日付パラメータなしでエクスポート
      exportLogStore({
        outputPath: outputPath || undefined,
      });
    }
  };

  const handlePresetSelect = (preset: PeriodPreset) => {
    setSelectedPreset(preset);
    // カスタム期間以外の場合は日付をクリア
    if (preset !== 'custom') {
      setStartDate('');
      setEndDate('');
    }
  };

  const periodPresets = [
    { value: 'all' as const, label: t('settings.export.periodAll') },
    { value: 'recent3months' as const, label: t('settings.export.period3m') },
    { value: 'custom' as const, label: t('settings.export.periodCustom') },
  ];

  return (
    <SettingsSection title={t('settings.export.title')}>
      <SettingsGroup>
        <SettingsItem label={t('settings.export.period')}>
          <SegmentedControl
            label={t('settings.export.period')}
            value={selectedPreset}
            options={periodPresets}
            onValueChange={handlePresetSelect}
          />
        </SettingsItem>
        {selectedPreset === 'custom' && (
          <div className="flex items-center justify-end gap-2 px-4 py-3">
            <Input
              type="date"
              aria-label={t('settings.export.startDate')}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-40"
            />
            <span aria-hidden className="text-muted-foreground">
              –
            </span>
            <Input
              type="date"
              aria-label={t('settings.export.endDate')}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-40"
            />
          </div>
        )}
        <div className="flex items-center gap-2 py-2.5 pr-2.5 pl-4">
          <label htmlFor="outputPath" className="mr-4 shrink-0 text-sm">
            {t('settings.export.destination')}
          </label>
          <Input
            id="outputPath"
            type="text"
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="rounded-control"
            aria-label={t('settings.paths.browse')}
            title={t('settings.paths.browse')}
            onClick={() => void selectOutputDir()}
          >
            <FolderOpen aria-hidden className="size-4" />
          </Button>
        </div>
      </SettingsGroup>
      <div className="flex justify-end pt-1">
        <Button
          onClick={handleExport}
          disabled={
            isExporting ||
            (selectedPreset === 'custom' && (!startDate || !endDate))
          }
        >
          {isExporting
            ? t('settings.export.running')
            : t('settings.export.run')}
        </Button>
      </div>
    </SettingsSection>
  );
});

DataExport.displayName = 'DataExport';

export default DataExport;
