import { memo } from 'react';

import { Switch } from '@/components/ui/switch';
import { trpcReact } from '@/trpc';

import { useToast } from '../../hooks/use-toast';
import { useI18n } from '../../i18n/store';
import { SettingsGroup, SettingsItem } from './common';

/** 自動起動と、閉じている間の動作の設定 */
const SystemSettings = memo(() => {
  const { t } = useI18n();
  const { toast } = useToast();
  const utils = trpcReact.useUtils();

  const { data: startupLaunch, isLoading: isStartupLoading } =
    trpcReact.backgroundSettings.getIsAppAutoStartEnabled.useQuery();
  const { mutate: setStartupLaunch, isPending: isStartupUpdating } =
    trpcReact.backgroundSettings.setIsAppAutoStartEnabled.useMutation({
      onMutate: async (newValue) => {
        await utils.backgroundSettings.getIsAppAutoStartEnabled.cancel();
        const previousValue =
          utils.backgroundSettings.getIsAppAutoStartEnabled.getData();
        utils.backgroundSettings.getIsAppAutoStartEnabled.setData(
          undefined,
          newValue,
        );
        return { previousValue };
      },
      onError: (err, _newValue, context) => {
        utils.backgroundSettings.getIsAppAutoStartEnabled.setData(
          undefined,
          context?.previousValue,
        );
        console.error('Failed to update startup launch setting:', err);
        toast({
          title: t('settings.system.startupLaunch'),
          description: t('settings.system.startupError'),
          variant: 'destructive',
        });
      },
      onSuccess: () => {
        toast({
          title: t('settings.system.startupLaunch'),
          description: t('settings.system.startupSuccess'),
        });
      },
      onSettled: () => {
        void utils.backgroundSettings.getIsAppAutoStartEnabled.invalidate();
      },
    });

  const { data: backgroundUpdate } =
    trpcReact.backgroundSettings.getIsBackgroundFileCreationEnabled.useQuery();
  const { mutate: setBackgroundUpdate } =
    trpcReact.backgroundSettings.setIsBackgroundFileCreationEnabled.useMutation(
      {
        onSuccess: () => {
          void utils.backgroundSettings.getIsBackgroundFileCreationEnabled.invalidate();
        },
      },
    );

  const { data: worldJoinImageGeneration } =
    trpcReact.backgroundSettings.getWorldJoinImageGenerationEnabled.useQuery();
  const { mutate: setWorldJoinImageGeneration } =
    trpcReact.backgroundSettings.setWorldJoinImageGenerationEnabled.useMutation(
      {
        onSuccess: () => {
          void utils.backgroundSettings.getWorldJoinImageGenerationEnabled.invalidate();
        },
      },
    );

  return (
    <SettingsGroup>
      <SettingsItem
        label={t('settings.system.startupLaunch')}
        disabled={isStartupLoading || isStartupUpdating}
      >
        <Switch
          checked={startupLaunch ?? false}
          onCheckedChange={setStartupLaunch}
          disabled={isStartupLoading || isStartupUpdating}
          aria-label={t('settings.system.startupLaunch')}
        />
      </SettingsItem>

      <SettingsItem label={t('settings.system.backgroundUpdate')}>
        <Switch
          checked={backgroundUpdate ?? false}
          onCheckedChange={setBackgroundUpdate}
          aria-label={t('settings.system.backgroundUpdate')}
        />
      </SettingsItem>

      <SettingsItem
        label={t('settings.system.worldJoinImageGeneration')}
        description={t('settings.system.worldJoinImageGenerationDescription')}
      >
        <Switch
          checked={worldJoinImageGeneration ?? false}
          onCheckedChange={setWorldJoinImageGeneration}
          aria-label={t('settings.system.worldJoinImageGeneration')}
        />
      </SettingsItem>
    </SettingsGroup>
  );
});

SystemSettings.displayName = 'SystemSettings';

export default SystemSettings;
