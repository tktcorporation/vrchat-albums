import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';

import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import { useI18n } from '../../i18n/store';
import { CenteredMessage } from '../CenteredMessage';

const GalleryErrorFallback = ({ error }: FallbackProps) => {
  const { t } = useI18n();
  const reloadWindow = trpcReact.electronUtil.reloadWindow.useMutation();
  return (
    <CenteredMessage
      className="bg-background"
      icon={<CircleAlert aria-hidden />}
      tone="alert"
      title={t('common.errorBoundary.title')}
      hint={error instanceof Error ? error.message : undefined}
    >
      <Button onClick={() => reloadWindow.mutate()}>
        {t('common.errorBoundary.retry')}
      </Button>
    </CenteredMessage>
  );
};

/** 一覧の描画中のエラーを受け止め、アプリ全体を落とさずに読み込み直せるようにする。 */
export const GalleryErrorBoundary = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary FallbackComponent={GalleryErrorFallback}>
    {children}
  </ErrorBoundary>
);
