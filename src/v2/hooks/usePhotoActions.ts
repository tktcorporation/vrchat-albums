import { trpcReact } from '@/trpc';

import { useI18n } from '../i18n/store';
import { isPhotoLoaded, type Photo } from '../types/photo';
import { useToast } from './use-toast';

/** 写真 1 枚に対する操作。一覧の右クリックメニューとビューアで同じものを使う。 */
export const usePhotoActions = (photo: Photo | null) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const copyPath = trpcReact.electronUtil.copySingleImagePath.useMutation({
    onSuccess: () => toast({ title: t('locationHeader.copied') }),
  });
  const openInApp =
    trpcReact.electronUtil.openPhotoPathWithPhotoApp.useMutation();
  const showInFolder = trpcReact.openDirOnExplorer.useMutation();
  const path = photo && isPhotoLoaded(photo) ? photo.photoPath.value : null;

  return {
    path,
    copy: () => path && copyPath.mutate(path),
    openInPhotoApp: () => path && openInApp.mutate(path),
    showInFolder: () => path && showInFolder.mutate(path),
  };
};
