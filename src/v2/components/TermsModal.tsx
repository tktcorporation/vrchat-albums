import { FileText, Shield } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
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
    <h2 className="text-base font-semibold text-foreground mt-6 mb-2">
      {children}
    </h2>
  ),
  h3: ({ children }: { children?: React.ReactNode }) => (
    <h3 className="text-sm font-semibold text-foreground/90 mt-4 mb-2">
      {children}
    </h3>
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
  const [_accepted, setAccepted] = useState(false);

  const terms = jaTerms;

  /**
   * 利用規約への同意を記録し、親コンポーネントへ通知する。
   * TermsModal 内部でのみ使用されるクリックハンドラ。
   */
  const handleAccept = () => {
    setAccepted(true);
    onAccept();
  };

  return (
    <Dialog open={open} onOpenChange={canClose ? () => {} : undefined}>
      <DialogContent
        closeLabel={t('common.close')}
        className="max-w-[800px] w-[calc(100svw-2rem)] gap-4 h-[80vh] grid-rows-[auto_minmax(0,1fr)_auto]"
        showCloseButton={canClose}
      >
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            {isUpdate ? t('terms.updateTitle') : t('terms.title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('terms.title')}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="h-full pr-4">
          <div className="space-y-8">
            <section>
              <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                <FileText className="h-5 w-5" />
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
              <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                <Shield className="h-5 w-5" />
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

        <DialogFooter>
          <Button onClick={handleAccept}>{t('terms.accept')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
