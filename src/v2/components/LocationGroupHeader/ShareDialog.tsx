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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Label } from '../../../components/ui/label';
import { Switch } from '../../../components/ui/switch';
import { ICON_SIZE } from '../../constants/ui';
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
  const retry = !imageUrl
    ? retryWorld
    : !base64Data
      ? () => void reloadImage()
      : worldName
        ? () => void regenerate()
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
      <DialogContent className="w-full max-w-2xl h-[70vh] flex flex-col p-0 backdrop-blur-xl bg-popover/80 border border-border/20 shadow-2xl">
        <DialogHeader className="pl-6 pr-14 py-3 border-b border-border/20 flex flex-row items-center justify-between">
          <DialogTitle className="text-lg font-semibold text-foreground">
            {t('locationHeader.share')}
          </DialogTitle>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyShareImageToClipboard()}
              disabled={unavailable}
              className="p-2 rounded-lg bg-background/20 hover:bg-background/30 border border-border/30 text-muted-foreground transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label={t('locationHeader.copyToClipboard')}
              title={t('locationHeader.copyToClipboard')}
            >
              <Copy className={ICON_SIZE.md.class} />
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadShareImagePng()}
              disabled={unavailable}
              className="p-2 rounded-lg bg-background/20 hover:bg-background/30 border border-border/30 text-muted-foreground transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label={t('locationHeader.downloadImage')}
              title={t('locationHeader.downloadImage')}
            >
              <Download className={ICON_SIZE.md.class} />
            </button>
          </div>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 p-4 items-center justify-center">
          <div className="h-full w-full">
            <ContextMenu>
              <ContextMenuTrigger className="block size-full">
                <div className="flex size-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
                  {pending ? (
                    <LoaderCircle
                      aria-label={t('common.loading')}
                      role="status"
                      className={`${ICON_SIZE.lg.class} animate-spin motion-reduce:animate-none`}
                    />
                  ) : previewBase64 ? (
                    <img
                      src={`data:image/png;base64,${previewBase64}`}
                      alt={worldName ?? t('locationHeader.share')}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <>
                      <p role="status">
                        {!base64Data
                          ? t('locationHeader.imageUnavailable')
                          : t('locationHeader.previewGenerationFailed')}
                      </p>
                      {retry && (
                        <Button onClick={retry}>
                          {t('common.errorBoundary.retry')}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent className="bg-popover/95 backdrop-blur-md border border-border/30 shadow-lg">
                <ContextMenuItem
                  className="hover:bg-muted/50 focus:bg-muted/60 flex items-center gap-2"
                  onClick={() => void handleCopyShareImageToClipboard()}
                  disabled={unavailable}
                >
                  <Copy className={ICON_SIZE.sm.class} />
                  <span>{t('locationHeader.copyToClipboard')}</span>
                </ContextMenuItem>
                <ContextMenuItem
                  className="hover:bg-muted/50 focus:bg-muted/60 flex items-center gap-2"
                  onClick={() => void handleDownloadShareImagePng()}
                  disabled={unavailable}
                >
                  <Download className={ICON_SIZE.sm.class} />
                  <span>{t('locationHeader.downloadImage')}</span>
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </div>
        </div>
        <DialogFooter className="px-6 py-4 border-t border-border/20">
          <div className="flex items-center space-x-2">
            <Switch
              id="show-all-players"
              className="data-[state=checked]:bg-primary/90 data-[state=unchecked]:bg-muted"
              checked={showAllPlayers}
              onCheckedChange={setShowAllPlayers}
            />
            <Label
              htmlFor="show-all-players"
              className="text-sm text-foreground cursor-pointer"
            >
              {t('locationHeader.showAllPlayers')}
            </Label>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
