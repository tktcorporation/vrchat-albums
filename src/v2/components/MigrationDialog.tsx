import { ArrowRight, FolderOpen, LoaderCircle } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { trpcReact } from '@/trpc';

import { useToast } from '../hooks/use-toast';
import { useI18n } from '../i18n/store';

interface MigrationDialogProps {
  open: boolean;
  onClose: () => void;
  onMigrationComplete: () => void;
  onMigrationFailed: () => void;
}

/**
 * 旧アプリからのデータ移行確認ダイアログ
 */
export const MigrationDialog: React.FC<MigrationDialogProps> = ({
  open,
  onClose,
  onMigrationComplete,
  onMigrationFailed,
}) => {
  const { toast } = useToast();
  const { t, language } = useI18n();
  const [isProcessing, setIsProcessing] = useState(false);

  const performMigration = trpcReact.settings.performMigration.useMutation({
    onMutate: () => {
      setIsProcessing(true);
    },
    onSuccess: (result) => {
      // 移行された項目をリストアップ
      const migratedItems = [];
      if (result.details.database) {
        migratedItems.push(t('migration.items.database'));
      }
      if (result.details.logStore) {
        migratedItems.push(t('migration.items.logStore'));
      }
      if (result.details.settings) {
        migratedItems.push(t('migration.items.settings'));
      }

      toast({
        title: t('migration.toast.success'),
        description:
          migratedItems.length > 0
            ? t('migration.toast.successDetail').replace(
                '{items}',
                new Intl.ListFormat(language).format(migratedItems),
              )
            : t('migration.toast.success'),
      });
      onMigrationComplete();
    },
    onError: (error) => {
      toast({
        variant: 'destructive',
        title: t('migration.toast.error'),
        description: error.message,
      });
      setIsProcessing(false);
      onMigrationFailed();
    },
  });

  const handleMigration = () => {
    performMigration.mutate();
  };

  const handleCancel = () => {
    if (!isProcessing) {
      onClose();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleCancel}>
      <DialogContent
        closeLabel={t('common.close')}
        className="w-[min(28rem,100svw-2rem)] gap-6"
      >
        <DialogHeader>
          <DialogTitle>{t('migration.title')}</DialogTitle>
          <DialogDescription className="pt-1 leading-relaxed">
            {t('migration.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-center gap-5 rounded-panel bg-foreground/4 py-6 text-xs text-muted-foreground">
          <div className="flex w-24 flex-col items-center gap-2 text-center">
            <FolderOpen aria-hidden className="size-8" strokeWidth={1.4} />
            {t('migration.labels.oldApp')}
          </div>
          <ArrowRight aria-hidden className="size-5" strokeWidth={1.6} />
          <div className="flex w-24 flex-col items-center gap-2 text-center text-foreground">
            <FolderOpen aria-hidden className="size-8" strokeWidth={1.4} />
            {t('migration.labels.newApp')}
          </div>
        </div>

        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>{t('migration.labels.note1')}</li>
          <li>{t('migration.labels.note2')}</li>
        </ul>

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={handleCancel}
            disabled={isProcessing}
          >
            {t('migration.buttons.skip')}
          </Button>
          <Button onClick={handleMigration} disabled={isProcessing}>
            {isProcessing && (
              <LoaderCircle
                aria-hidden
                className="size-4 animate-spin motion-reduce:animate-none"
              />
            )}
            {isProcessing
              ? t('migration.buttons.migrating')
              : t('migration.buttons.migrate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
