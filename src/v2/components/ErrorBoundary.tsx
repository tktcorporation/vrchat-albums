import { CircleAlert } from 'lucide-react';
import type React from 'react';
import { ErrorBoundary as ReactErrorBoundary } from 'react-error-boundary';
import { match, P } from 'ts-pattern';

import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import { useI18n } from '../i18n/store';
import { CenteredMessage } from './CenteredMessage';

interface Props {
  children: React.ReactNode;
  /** 画面を読み直す処理。省くと、処理本体に一覧のウィンドウの読み直しを頼む */
  onReload?: () => void;
}

const getErrorMessage = (error: unknown): string | undefined =>
  match(error)
    .with(P.instanceOf(Error), (e) => e.message)
    .with(P.string, (s) => s)
    .otherwise((): undefined => undefined);
/**
 * エラーバウンダリー発火時に表示するフォールバック UI コンポーネント。
 */
const ErrorFallback: React.FC<{
  error: unknown;
  resetErrorBoundary: () => void;
  onReload?: () => void;
}> = ({ error, resetErrorBoundary, onReload }) => {
  const { t } = useI18n();
  const reloadMutation = trpcReact.electronUtil.reloadWindow.useMutation();
  /** エラー発生時にウィンドウをリロードして再試行する */
  const handleRetry = () => {
    if (onReload) {
      onReload();
      return;
    }
    reloadMutation.mutate();
    resetErrorBoundary();
  };

  return (
    <div className="flex h-screen bg-background">
      <CenteredMessage
        icon={<CircleAlert aria-hidden />}
        tone="alert"
        title={t('common.errorBoundary.title')}
        hint={getErrorMessage(error)}
      >
        <Button onClick={handleRetry}>{t('common.errorBoundary.retry')}</Button>
      </CenteredMessage>
    </div>
  );
};

/** 捕捉したエラー情報をコンソールに出力する */
const onBoundaryError = (error: unknown, info: React.ErrorInfo) => {
  console.error('エラーバウンダリーでエラーをキャッチしました:', error, info);
};

/**
 * ReactErrorBoundary を用いて子要素のレンダリングエラーを捕捉するコンポーネント。
 * 捕捉したエラーはログに出力されリロードボタンを提供する。
 */
export const ErrorBoundary: React.FC<Props> = ({ children, onReload }) => {
  return (
    <ReactErrorBoundary
      fallbackRender={(props) => (
        <ErrorFallback {...props} onReload={onReload} />
      )}
      onError={onBoundaryError}
    >
      {children}
    </ReactErrorBoundary>
  );
};
