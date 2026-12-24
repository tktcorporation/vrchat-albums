import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';

import { useThumbnail } from '../hooks/useThumbnailCache';
import { useI18n } from '../i18n/store';
import type { ViewerPhoto } from './session';

/** 写真をゴミ箱へ移す前の確認。どの写真かは文でなく写真で示す。 */
export const TrashDialog = ({
  photo,
  onConfirm,
  onClose,
}: {
  photo: ViewerPhoto;
  onConfirm: () => void;
  onClose: () => void;
}) => {
  const { t } = useI18n();
  const src = useThumbnail(photo.path);
  const [previousFocus] = useState(() => document.activeElement);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (previousFocus instanceof HTMLElement) {
            previousFocus.focus();
          }
        }}
        className="w-80 justify-items-center gap-5"
      >
        {src ? (
          <img
            src={src}
            alt={photo.name}
            className="max-h-40 max-w-full rounded-media object-contain"
          />
        ) : (
          <p className="text-center text-xs break-all text-muted-foreground">
            {photo.name}
          </p>
        )}
        <DialogTitle className="text-base">
          {t('viewer.trashTitle')}
        </DialogTitle>
        <DialogFooter className="w-full gap-2 sm:space-x-0">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('viewer.cancel')}
          </Button>
          <Button variant="destructive" className="flex-1" onClick={onConfirm}>
            {t('viewer.trash')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
