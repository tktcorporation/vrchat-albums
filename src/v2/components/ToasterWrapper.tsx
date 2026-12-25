import { match } from 'ts-pattern';

import { Toaster } from '@/components/ui/toaster';
import { trpcReact } from '@/trpc';

import { type EntryState, isShownByEntryScreen } from '../entryFlow/entryFlow';
import { useToast } from '../hooks/use-toast';
import { useLogsNotStoredNotice } from '../hooks/useLogsNotStoredNotice';
import { useI18n } from '../i18n/store';
import { ERROR_CATEGORIES, ERROR_CODES } from '../types/errors';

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
export const ToasterWrapper = ({ phase }: { phase: EntryState['phase'] }) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const notifyLogsNotStored = useLogsNotStoredNotice();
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
            if (
              structuredMessage.errorInfo?.code ===
              ERROR_CODES.LOG_STORE_WRITE_FAILED
            ) {
              notifyLogsNotStored();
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
