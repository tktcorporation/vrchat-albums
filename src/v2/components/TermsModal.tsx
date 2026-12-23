import type React from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogContent,
  DialogTitle,
} from '../../components/ui/dialog';
import { ScrollArea } from '../../components/ui/scroll-area';
import { terms as jaTerms } from '../constants/terms/ja';
import { useI18n } from '../i18n/store';

/**
 * Markdownコンテンツ用のカスタムコンポーネント定義
 * Tailwindスタイリングを適用してリッチな表示を実現
 */
const markdownComponents = {
  h2: ({ children }: { children?: React.ReactNode }) => (
    <h2 className="mt-6 mb-2 text-sm font-semibold">{children}</h2>
  ),
  h3: ({ children }: { children?: React.ReactNode }) => (
    <h3 className="mt-4 mb-1.5 text-sm font-medium">{children}</h3>
  ),
  p: ({ children }: { children?: React.ReactNode }) => (
    <p className="text-sm leading-relaxed text-muted-foreground mb-3">
      {children}
    </p>
  ),
  ul: ({ children }: { children?: React.ReactNode }) => (
    <ul className="list-disc list-outside text-sm text-muted-foreground mb-3 space-y-1 ml-5">
      {children}
    </ul>
  ),
  li: ({ children }: { children?: React.ReactNode }) => (
    <li className="leading-relaxed">{children}</li>
  ),
  strong: ({ children }: { children?: React.ReactNode }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
};

interface TermsModalProps {
  open: boolean;
  onAccept: () => void;
  isUpdate?: boolean;
  canClose?: boolean;
}

/**
 * 利用規約とプライバシーポリシーを提示するモーダル。
 * アプリ初回起動時や更新時に表示される。
 * Markdownコンテンツをリッチにレンダリングする。
 */
export const TermsModal = ({
  open,
  onAccept,
  isUpdate = false,
  canClose = true,
}: TermsModalProps) => {
  const { t } = useI18n();
  const terms = jaTerms;

  return (
    <Dialog open={open} onOpenChange={canClose ? () => {} : undefined}>
      <DialogContent
        closeLabel={t('common.close')}
        className="h-[min(44rem,84vh)] w-[min(42rem,100svw-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0"
        showCloseButton={canClose}
      >
        <DialogHeader className="px-8 pt-7 pb-4">
          <DialogTitle className="text-xl font-bold">
            {isUpdate ? t('terms.updateTitle') : t('terms.title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('terms.title')}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="h-full px-8">
          <div className="space-y-8 pb-6">
            <section>
              <h3 className="mb-3 text-base font-semibold">
                {terms.sections.termsOfService.title}
              </h3>
              <div className="space-y-2">
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  components={markdownComponents}
                >
                  {terms.sections.termsOfService.content}
                </Markdown>
              </div>
            </section>

            <section>
              <h3 className="mb-3 text-base font-semibold">
                {terms.sections.privacyPolicy.title}
              </h3>
              <div className="space-y-2">
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  components={markdownComponents}
                >
                  {terms.sections.privacyPolicy.content}
                </Markdown>
              </div>
            </section>
          </div>
        </ScrollArea>

        <DialogFooter className="px-8 border-t py-5">
          <Button onClick={onAccept}>{t('terms.accept')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
