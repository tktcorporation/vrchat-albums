import { Effect } from 'effect';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { memo, useCallback, useState } from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';
import { trpcClient, trpcReact } from '@/trpc';

import { Button } from '../../../components/ui/button';
import { RELEASES_LATEST_URL } from '../../constants/externalLinks';
import { useI18n } from '../../i18n/store';
import { SettingsGroup, SettingsItem } from './common';
import SqliteConsole from './SqliteConsole';

/** アップデートチェック時のエラー型 */
interface UpdateCheckError {
  type: 'UPDATE_CHECK_FAILED';
}

/**
 * アップデートチェックの UI 状態。
 * 不正な状態の組み合わせを型レベルで防ぐために Union 型で定義。
 */
type UpdateCheckState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'available'; version: string; canAutoInstall: boolean }
  | { status: 'downloaded' }
  | { status: 'up-to-date' }
  | { status: 'error' };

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
  const [updateState, setUpdateState] = useState<UpdateCheckState>({
    status: 'idle',
  });
  const utils = trpcReact.useUtils();
  /**
   * アップデートを確認し、結果に応じて状態を更新する。
   * tRPC クライアント呼び出しを Effect.tryPromise でラップし、
   * エラーを UpdateCheckError として型安全に伝播する。
   */
  const handleCheckForUpdates = useCallback(() => {
    setUpdateState({ status: 'checking' });

    type CheckResult =
      | { status: 'up-to-date' }
      | { status: 'available'; version: string; canAutoInstall: boolean }
      | { status: 'downloaded' };

    const checkEffect: Effect.Effect<CheckResult, UpdateCheckError> =
      Effect.tryPromise({
        try: () => trpcClient.settings.checkForUpdatesAndReturnResult.query(),
        catch: (): UpdateCheckError => ({ type: 'UPDATE_CHECK_FAILED' }),
      }).pipe(
        Effect.flatMap(
          (result): Effect.Effect<CheckResult, UpdateCheckError> => {
            if (!result.isUpdateAvailable || !result.updateInfo) {
              return Effect.succeed({ status: 'up-to-date' });
            }
            const version = result.updateInfo.updateInfo.version;
            // 自動インストールできる環境ではチェック後すぐにダウンロードが始まる。
            // ダウンロード済みかどうかと、自動インストールできるかを確認して表示を分ける。
            return Effect.tryPromise({
              try: () => trpcClient.updater.getUpdateStatus.query(),
              catch: (): UpdateCheckError => ({
                type: 'UPDATE_CHECK_FAILED',
              }),
            }).pipe(
              Effect.map((downloadStatus) =>
                downloadStatus.updateDownloaded
                  ? { status: 'downloaded' as const }
                  : {
                      status: 'available' as const,
                      version,
                      canAutoInstall: downloadStatus.canAutoInstall,
                    },
              ),
            );
          },
        ),
      );
    const program = checkEffect.pipe(
      Effect.match({
        onSuccess: (state) => setUpdateState(state),
        onFailure: () => setUpdateState({ status: 'error' }),
      }),
    );

    // ここで見つかった新バージョンをヘッダーにも出すため、確認後にアップデート状態を取り直す
    void Effect.runPromise(program).then(() =>
      utils.updater.getUpdateStatus.invalidate(),
    );
  }, [utils]);
  const { mutate: quitAndInstall, isPending: isInstalling } =
    trpcReact.updater.quitAndInstall.useMutation();
  const { mutate: openUrl } =
    trpcReact.electronUtil.openUrlInDefaultBrowser.useMutation();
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
  const updateAction = match(updateState)
    .with({ status: 'available', canAutoInstall: false }, () => (
      <Button size="sm" onClick={() => openUrl(RELEASES_LATEST_URL)}>
        {t('settings.info.update.openDownloadPage')}
      </Button>
    ))
    .with({ status: 'downloaded' }, () => (
      <Button
        size="sm"
        onClick={() => quitAndInstall()}
        disabled={isInstalling}
      >
        {t('settings.info.update.installAndRestart')}
      </Button>
    ))
    .otherwise(({ status }) => (
      <Button
        variant="secondary"
        size="sm"
        onClick={handleCheckForUpdates}
        disabled={status === 'checking'}
      >
        <RefreshCw
          aria-hidden
          className={cn(
            'size-4',
            status === 'checking' && 'animate-spin motion-reduce:animate-none',
          )}
        />
        {t('settings.info.update.checkForUpdates')}
      </Button>
    ));
  const updateMessage = match(updateState)
    .with({ status: 'idle' }, () => null)
    .with({ status: 'checking' }, () => t('settings.info.update.checking'))
    .with({ status: 'up-to-date' }, () => t('settings.info.update.upToDate'))
    .with({ status: 'available' }, ({ version }) =>
      t('settings.info.update.available').replace('{version}', version),
    )
    .with({ status: 'downloaded' }, () => t('settings.info.update.downloaded'))
    .with({ status: 'error' }, () => t('settings.info.update.checkFailed'))
    .exhaustive();

  return (
    <SettingsGroup>
      <div className="flex min-h-18 items-center justify-between gap-6 px-4 py-3">
        <div>
          <div className="font-semibold">VRChat Albums</div>
          <div className="mt-0.5 flex gap-3 text-xs text-muted-foreground tabular-nums">
            <button
              type="button"
              className="cursor-default rounded-item focus-visible:outline-2 focus-visible:outline-ring"
              onClick={handleVersionClick}
            >
              {appVersion}
            </button>
            <span
              role="status"
              className={cn(
                updateState.status === 'error' && 'text-destructive',
              )}
            >
              {updateMessage}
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
