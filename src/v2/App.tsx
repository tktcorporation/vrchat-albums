import { CircleAlert } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { match } from 'ts-pattern';

import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/toaster';
import { trpcReact } from '@/trpc';
import { TrpcWrapper } from '@/trpcWrapper';

import { AppHeader } from './components/AppHeader';
import { CenteredMessage } from './components/CenteredMessage';
import { ErrorBoundary } from './components/ErrorBoundary';
import PhotoGallery from './components/PhotoGallery';
import PathSettings from './components/settings/PathSettings';
import { StartupTimelineScreen } from './components/startup/StartupTimelineScreen';
import { TermsModal } from './components/TermsModal';
import { UpdateInstallingScreen } from './components/UpdateInstallingScreen';
import { ThemeProvider } from './contexts/ThemeContext';
import { type EntryState, isShownByEntryScreen } from './entryFlow/entryFlow';
import { useEntryFlow } from './entryFlow/useEntryFlow';
import { useToast } from './hooks/use-toast';
import { useIsInstallingUpdate } from './hooks/useAppUpdate';
import { useInitProgress } from './hooks/useInitProgress';
import { useLoadingState } from './hooks/useLoadingState';
import { useI18n } from './i18n/store';
import {
  ERROR_CATEGORIES,
  type ParsedErrorInfo,
  parseErrorFromTRPC,
} from './types/errors';

/**
 * アプリ全体をエラーバウンダリや各種プロバイダーで包むルートコンポーネント。
 * `main.tsx` から呼び出され、UI をレンダリングするエントリーポイントとなる。
 *
 * 通知（Toaster）は起動の流れのどの段階でも出せるよう、画面の出し分けより外に置く。
 */
function App() {
  return (
    <ErrorBoundary>
      <TrpcWrapper>
        <ThemeProvider>
          <div className="h-screen flex flex-col overflow-hidden">
            <AppEntry />
          </div>
        </ThemeProvider>
      </TrpcWrapper>
    </ErrorBoundary>
  );
}

/** 起動の流れの段階を、画面と通知の両方へ渡す。 */
const AppEntry = () => {
  const flow = useEntryFlow();
  const isInstallingUpdate = useIsInstallingUpdate();
  // 始めた後は処理本体との接続が閉じていくので、操作できる画面を残さない
  if (isInstallingUpdate) {
    return <UpdateInstallingScreen />;
  }
  return (
    <>
      <ToasterWrapper phase={flow.state.phase} />
      <EntryScreen {...flow} />
    </>
  );
};

/**
 * 起動の流れの段階（`useEntryFlow`）に応じて画面を出し分ける。どの画面を出すかはここだけで決まる。
 */
const EntryScreen = ({
  state,
  acceptTerms,
  retry,
}: ReturnType<typeof useEntryFlow>) => {
  return (
    match(state)
      .with({ phase: 'checkingTerms' }, () => <HeaderOnlyScreen />)
      .with({ phase: 'termsUnavailable' }, ({ error }) => (
        <TermsUnavailableScreen error={error} onRetry={retry} />
      ))
      .with({ phase: 'termsRequired' }, ({ reason }) => (
        <HeaderOnlyScreen>
          <TermsModal
            open
            onAccept={acceptTerms}
            isUpdate={reason === 'update'}
            canClose={false}
          />
        </HeaderOnlyScreen>
      ))
      // 再試行のたびに作り直し、前の試行の進捗を引き継がない
      .with({ phase: 'initializing' }, ({ attempt }) => (
        <StartupLoadingScreen key={attempt} />
      ))
      .with({ phase: 'setupRequired' }, () => (
        <SetupScreen onContinue={retry} />
      ))
      .with({ phase: 'initFailed' }, ({ error }) => (
        <InitFailedScreen error={error} onRetry={retry} />
      ))
      .with({ phase: 'ready' }, () => <GalleryScreen />)
      .exhaustive()
  );
};

/** ヘッダー（ウィンドウ操作を含む）だけの画面。規約の確認中と同意画面の背景に使う */
const HeaderOnlyScreen = ({ children }: { children?: ReactNode }) => (
  <div className="h-screen flex flex-col overflow-hidden bg-background">
    <AppHeader showGalleryControls={false} />
    {children}
  </div>
);

/** 保存された同意状況を読めなかったときの画面。読めるまでは先へ進めない */
const TermsUnavailableScreen = ({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) => {
  const { t } = useI18n();
  return (
    <HeaderOnlyScreen>
      <CenteredMessage
        icon={<CircleAlert aria-hidden />}
        tone="alert"
        title={t('terms.loadFailed')}
        hint={parseErrorFromTRPC(error).userMessage}
      >
        <Button onClick={onRetry}>{t('terms.retry')}</Button>
      </CenteredMessage>
    </HeaderOnlyScreen>
  );
};

/** 起動時の初期化の進み具合を出す画面。起動時の実行の進捗だけを見る */
const StartupLoadingScreen = () => {
  const { progress, overallProgress, details, syncMode, isFirstLaunch, stats } =
    useInitProgress({ runKind: 'startup' });
  return (
    <StartupTimelineScreen
      runStage={progress?.stage ?? null}
      overallProgress={overallProgress}
      details={details}
      syncMode={syncMode}
      isFirstLaunch={isFirstLaunch}
      stats={stats}
    />
  );
};

const GalleryScreen = () => {
  const loadingState = useLoadingState();
  return <PhotoGallery {...loadingState} />;
};

/**
 * 構造化エラー情報を持つトーストメッセージの型定義
 */
interface StructuredToastMessage {
  message: string;
  errorInfo?: {
    code: string;
    category: string;
    userMessage: string;
  };
}

/**
 * エラーカテゴリーに基づいてトーストのvariantを決定
 */
function getToastVariant(
  category?: string,
): 'default' | 'destructive' | 'warning' {
  if (!category) {
    return 'default';
  }

  return match(category)
    .with(ERROR_CATEGORIES.FILE_NOT_FOUND, () => 'warning' as const)
    .with(ERROR_CATEGORIES.VALIDATION_ERROR, () => 'warning' as const)
    .with(ERROR_CATEGORIES.SETUP_REQUIRED, () => 'default' as const)
    .with(ERROR_CATEGORIES.PERMISSION_DENIED, () => 'destructive' as const)
    .with(ERROR_CATEGORIES.DATABASE_ERROR, () => 'destructive' as const)
    .with(ERROR_CATEGORIES.NETWORK_ERROR, () => 'destructive' as const)
    .otherwise(() => 'destructive' as const);
}

/**
 * トーストイベントを購読して `Toaster` コンポーネントを表示するラッパー。
 * 構造化エラー情報に基づいて適切なトーストvariantを選択する。
 */
const ToasterWrapper = ({ phase }: { phase: EntryState['phase'] }) => {
  const { t } = useI18n();
  const { toast } = useToast();
  trpcReact.subscribeToast.useSubscription(undefined, {
    onData: (content: unknown) => {
      match(content)
        // 構造化トーストメッセージの処理
        .when(
          (c): c is StructuredToastMessage =>
            typeof c === 'object' && c !== null && 'message' in c,
          (structuredMessage) => {
            if (
              isShownByEntryScreen(phase, structuredMessage.errorInfo?.category)
            ) {
              return;
            }
            const variant = getToastVariant(
              structuredMessage.errorInfo?.category,
            );

            toast({
              variant,
              description:
                structuredMessage.errorInfo?.userMessage ??
                structuredMessage.message,
              title: match(variant)
                .with('destructive', () => t('common.toast.error'))
                .with('warning', () => t('common.toast.warning'))
                .with('default', (): undefined => undefined)
                .exhaustive(),
            });
          },
        )
        // 従来の文字列メッセージの処理
        .when(
          (c): c is string => typeof c === 'string',
          (message) => {
            // 「予期しないエラー」以外は通常のトーストとして表示
            const isUnexpectedError = message.includes(
              '予期しないエラーが発生しました',
            );

            toast({
              variant: isUnexpectedError ? 'destructive' : 'default',
              description: message,
              title: isUnexpectedError ? t('common.toast.error') : undefined,
            });
          },
        )
        // その他の場合: 予期しないデータは無視
        // 想定外の形のデータは表示せずに捨てる。別のリクエストの応答が届く問題は、
        // tRPC クライアントを 1 つにして防いでいる（src/trpc.ts）
        .otherwise((c) => {
          if (import.meta.env.DEV) {
            console.warn(
              '[ToasterWrapper] Ignoring unexpected subscription data:',
              typeof c,
            );
          }
        });
    },
  });
  return <Toaster />;
};

/** 写真やログのフォルダが見つからず初期化できなかったときの画面。設定し直して初期化をやり直す */
const SetupScreen = ({ onContinue }: { onContinue: () => void }) => (
  <HeaderOnlyScreen>
    <div
      data-setup-screen
      className="flex-1 min-h-0 overflow-y-auto flex flex-col"
    >
      <div className="mx-auto my-auto w-full max-w-xl p-8 font-visit">
        <PathSettings showRefreshAll={false} onContinue={onContinue} />
      </div>
    </div>
  </HeaderOnlyScreen>
);

/** 初期設定では解決しない理由で初期化に失敗したときの画面 */
const InitFailedScreen = memo(
  ({ error, onRetry }: { error: ParsedErrorInfo; onRetry: () => void }) => {
    const { t } = useI18n();
    const kind = match(error.category)
      .with(ERROR_CATEGORIES.PERMISSION_DENIED, () => 'permission' as const)
      .with(ERROR_CATEGORIES.DATABASE_ERROR, () => 'database' as const)
      .with(ERROR_CATEGORIES.NETWORK_ERROR, () => 'network' as const)
      .otherwise(() => 'generic' as const);

    return (
      <HeaderOnlyScreen>
        <CenteredMessage
          icon={<CircleAlert aria-hidden />}
          tone="alert"
          title={t(`initError.${kind}`)}
          hint={error.userMessage}
        >
          <Button onClick={onRetry}>{t('initError.retry')}</Button>
          {kind === 'generic' && (
            <Button asChild variant="secondary">
              <a
                href="https://github.com/tktcorporation/vrchat-albums/issues/new"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('common.reportBug')}
              </a>
            </Button>
          )}
        </CenteredMessage>
      </HeaderOnlyScreen>
    );
  },
);

InitFailedScreen.displayName = 'InitFailedScreen';

export default App;
