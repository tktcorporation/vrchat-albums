import { Copy, Download, LoaderCircle } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../../../components/ui/context-menu';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Switch } from '../../../components/ui/switch';
import { useI18n } from '../../i18n/store';
import { downloadOrCopyImageAsPng } from '../../utils/shareUtils';

interface Player {
  id: string;
  playerId: string | null;
  playerName: string;
  joinDateTime: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface ShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** 閉じた後にフォーカスを戻す。渡さなければ失われる。 */
  onRestoreFocus?: () => void;
  worldName: string | null;
  worldId: string;
  joinDateTime: Date;
  imageUrl: string | null;
  loadingWorld?: boolean;
  retryWorld?: () => void;
  players: Player[] | null;
}

/**
 * ワールド情報と写真を共有するためのダイアログコンポーネント
 * プレビュー画像の生成、クリップボードへのコピー、ダウンロード機能を提供
 */
export const ShareDialog = ({
  isOpen,
  onClose,
  onRestoreFocus,
  worldName,
  worldId,
  joinDateTime,
  imageUrl,
  loadingWorld,
  retryWorld,
  players,
}: ShareDialogProps) => {
  const { t } = useI18n();
  const [showAllPlayers, setShowAllPlayers] = useState(false);
  // 画像のBase64変換をバックエンドに依頼
  const {
    data: base64Data,
    isFetching: loadingImage,
    refetch: reloadImage,
  } = trpcReact.vrchatApi.convertImageToBase64.useQuery(imageUrl ?? '', {
    enabled: Boolean(imageUrl) && isOpen,
    staleTime: 1000 * 60 * 5, // 5分間キャッシュ
    gcTime: 1000 * 60 * 30, // 30分間キャッシュを保持
  });
  /**
   * 共有用のプレビュー画像を Main プロセスで生成する。
   *
   * 背景: 入力(worldName, base64Data, players, showAllPlayers)に対して
   * 決定的な PNG を返す純粋な導出計算のため mutation ではなく query として扱う。
   * react-query の queryKey は値の構造的ハッシュで比較されるため、
   * `players` の配列参照が毎レンダー変わっても同じ内容なら再実行されない
   * (ADR-006: docs/adr/006-derived-data-trpc-query-not-mutation.md)。
   */
  const {
    data: previewBase64,
    isFetching: isGeneratingPreview,
    refetch: regenerate,
  } = trpcReact.imageGenerator.generateSharePreview.useQuery(
    {
      worldName: worldName ?? '',
      imageBase64: base64Data ?? '',
      players: players?.map((p) => ({ playerName: p.playerName })) ?? null,
      showAllPlayers,
    },
    {
      // isOpen も条件に含める: ダイアログを閉じても base64Data はキャッシュに
      // 残り続けるため、これが無いと閉じた後に players の内容が変わるだけで
      // queryKey が変化し、誰も見ていないダイアログのために worker が
      // 起動されてしまう
      enabled: isOpen && Boolean(base64Data) && Boolean(worldName),
      staleTime: Number.POSITIVE_INFINITY,
      gcTime: 1000 * 60 * 30,
    },
  );
  const pending =
    (!imageUrl && loadingWorld) || loadingImage || isGeneratingPreview;
  const unavailable = pending || !previewBase64;
  const retry = imageUrl
    ? !base64Data
      ? () => void reloadImage()
      : worldName
        ? () => void regenerate()
        : retryWorld
    : retryWorld;

  const copyImageMutation =
    trpcReact.electronUtil.copyImageDataByBase64.useMutation();
  const downloadImageMutation =
    trpcReact.electronUtil.downloadImageAsPhotoLogPng.useMutation();
  /** 生成済みの画像をクリップボードへコピーする */
  const handleCopyShareImageToClipboard = async () => {
    if (!previewBase64) {
      return;
    }
    await downloadOrCopyImageAsPng({
      pngBase64: previewBase64,
      filenameWithoutExt: worldName ?? 'image',
      downloadOrCopyMutation: {
        mutateAsync: async (params) => {
          await copyImageMutation.mutateAsync(params);
        },
      },
    });
  };
  /** 生成済みの画像をダウンロードする */
  const handleDownloadShareImagePng = async () => {
    if (!previewBase64) {
      return;
    }
    await downloadImageMutation.mutateAsync({
      worldId,
      joinDateTime,
      imageBase64: previewBase64,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus?.();
        }}
        closeLabel={t('common.close')}
        aria-describedby={undefined}
        className="flex h-[min(44rem,84vh)] w-[min(40rem,100svw-2rem)] flex-col gap-4"
      >
        <DialogTitle>{t('locationHeader.share')}</DialogTitle>
        <ContextMenu>
          <ContextMenuTrigger className="block min-h-0 flex-1">
            <div className="flex size-full flex-col items-center justify-center gap-3 rounded-panel bg-foreground/4 p-5 text-center text-sm text-muted-foreground">
              {pending ? (
                <LoaderCircle
                  aria-label={t('common.loading')}
                  role="status"
                  className="size-7 animate-spin motion-reduce:animate-none"
                />
              ) : previewBase64 ? (
                <img
                  src={`data:image/png;base64,${previewBase64}`}
                  alt={worldName ?? t('locationHeader.share')}
                  className="max-h-full max-w-full rounded-media object-contain shadow-float"
                />
              ) : (
                <>
                  <p role="status">
                    {!base64Data
                      ? t('locationHeader.imageUnavailable')
                      : t('locationHeader.previewGenerationFailed')}
                  </p>
                  {retry && (
                    <Button variant="secondary" size="sm" onClick={retry}>
                      {t('common.errorBoundary.retry')}
                    </Button>
                  )}
                </>
              )}
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem
              onClick={() => void handleCopyShareImageToClipboard()}
              disabled={unavailable}
            >
              <Copy aria-hidden className="size-4" />
              {t('locationHeader.copyToClipboard')}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => void handleDownloadShareImagePng()}
              disabled={unavailable}
            >
              <Download aria-hidden className="size-4" />
              {t('locationHeader.downloadImage')}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        <div className="flex flex-wrap items-center gap-2">
          <label className="mr-auto flex cursor-pointer items-center gap-2.5 text-sm">
            <Switch
              checked={showAllPlayers}
              onCheckedChange={setShowAllPlayers}
              aria-label={t('locationHeader.showAllPlayers')}
            />
            {t('locationHeader.showAllPlayers')}
          </label>
          <Button
            variant="secondary"
            type="button"
            onClick={() => void handleDownloadShareImagePng()}
            disabled={unavailable}
          >
            <Download aria-hidden className="size-4" />
            {t('locationHeader.downloadImage')}
          </Button>
          <Button
            type="button"
            onClick={() => void handleCopyShareImageToClipboard()}
            disabled={unavailable}
          >
            <Copy aria-hidden className="size-4" />
            {t('locationHeader.copyToClipboard')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
