import { trpcReact } from '@/trpc';

import { useI18n } from '../i18n/store';
import { useToast } from './use-toast';

/**
 * 写真 1 枚のファイルに対する操作。一覧と写真のウィンドウで同じものを使う。
 *
 * @param path まだ読み込んでいない写真では null。どの操作も何もしない
 * @param onError 失敗を画面に出す処理。一覧のウィンドウには処理本体からの通知が届くので要らない
 */
export const usePhotoActions = (
  path: string | null,
  onError?: (error: unknown) => void,
) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const copyPath = trpcReact.electronUtil.copySingleImagePath.useMutation({
    onSuccess: () => toast({ title: t('locationHeader.copied') }),
    onError,
  });
  const openInApp =
    trpcReact.electronUtil.openPhotoPathWithPhotoApp.useMutation({ onError });
  const showInFolder = trpcReact.openDirOnExplorer.useMutation({ onError });

  return {
    copy: () => path && copyPath.mutate(path),
    openInPhotoApp: () => path && openInApp.mutate(path),
    showInFolder: () => path && showInFolder.mutate(path),
  };
};
