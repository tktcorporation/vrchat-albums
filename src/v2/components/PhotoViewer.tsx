import * as DialogPrimitive from '@radix-ui/react-dialog';
import { format } from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect } from 'react';

import { cn } from '@/components/lib/utils';
import { trpcReact } from '@/trpc';

import { useDebounce } from '../hooks/useDebounce';
import { usePhotoActions } from '../hooks/usePhotoActions';
import { useThumbnail } from '../hooks/useThumbnailCache';
import { useI18n } from '../i18n/store';
import { isPhotoLoaded, type Photo } from '../types/photo';
import type { Visit } from './PhotoGallery/dayGroups';
import { useVisit } from './Visit/useVisit';
import { VisitMeta } from './Visit/VisitMeta';
import { WorldImage } from './Visit/WorldImage';

export interface ViewerItem {
  photo: Photo;
  visit: Visit;
}

interface PhotoViewerProps {
  /** 一覧に並んでいる順の写真 */
  items: ViewerItem[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** 閉じた後にフォーカスを戻す。渡さなければ失われる。 */
  onRestoreFocus: () => void;
}

/** 矢印キーを押し続けている間は元の写真を読まず、止まってから読む。 */
const ORIGINAL_PHOTO_DELAY_MS = 120;
/** 元の大きさの写真は 1 枚が数 MB あるため、見ている間と前後の 1 枚だけを保つ。 */
const ORIGINAL_PHOTO_CACHE_MS = 20_000;
const pathOf = (item: ViewerItem | undefined): string =>
  item && isPhotoLoaded(item.photo) ? item.photo.photoPath.value : '';
const ViewerButton = ({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick?: () => void;
  className?: string;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className={cn(
      'grid size-9 shrink-0 place-items-center rounded-full text-white/75 transition-colors duration-150 hover:bg-white/12 hover:text-white focus-visible:outline-2 focus-visible:outline-white',
      className,
    )}
  >
    {children}
  </button>
);

/** アプリの中で写真を大きく見る画面。矢印キーで一覧の順にめくれる。 */
export const PhotoViewer = ({
  items,
  index,
  onIndexChange,
  onClose,
  onRestoreFocus,
}: PhotoViewerProps) => {
  const { t } = useI18n();
  const item = items[index];
  const path = pathOf(item);
  const isSettled = useDebounce(path, ORIGINAL_PHOTO_DELAY_MS) === path;
  const actions = usePhotoActions(item.photo);
  const visit = useVisit(item.visit);
  const preview = useThumbnail(path, path !== '');
  const { data: original, isError } =
    trpcReact.vrchatPhoto.getVRChatPhotoOriginal.useQuery(path, {
      enabled: isSettled && path !== '',
      staleTime: Number.POSITIVE_INFINITY,
      gcTime: ORIGINAL_PHOTO_CACHE_MS,
    });
  const utils = trpcReact.useUtils();
  const hasPrevious = index > 0;
  const hasNext = index < items.length - 1;
  const nextPath = pathOf(items[index + 1]);
  const previousPath = pathOf(items[index - 1]);

  useEffect(() => {
    if (!isSettled) {
      return;
    }
    for (const neighbor of [nextPath, previousPath]) {
      if (neighbor) {
        void utils.vrchatPhoto.getVRChatPhotoOriginal.prefetch(neighbor, {
          staleTime: Number.POSITIVE_INFINITY,
          gcTime: ORIGINAL_PHOTO_CACHE_MS,
        });
      }
    }
  }, [isSettled, nextPath, previousPath, utils]);

  const src = original?.data ?? null;
  const isUnavailable = isError || Boolean(original?.error);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 bg-stage z-50 animate-in fade-in-0 duration-150 motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-testid="photo-viewer"
          className="fixed inset-0 z-50 flex flex-col bg-stage font-visit text-white outline-none animate-in fade-in-0 duration-150 motion-reduce:animate-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus();
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' && hasPrevious) {
              onIndexChange(index - 1);
            }
            if (event.key === 'ArrowRight' && hasNext) {
              onIndexChange(index + 1);
            }
          }}
        >
          <header className="window-drag flex h-14 shrink-0 items-center gap-3 pr-2.5 pl-4">
            <WorldImage
              worldId={item.visit.worldInfo?.worldId ?? null}
              size="small"
              className="size-8 shrink-0 rounded-full"
            />
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate text-sm font-semibold">
                {visit.name}
              </DialogPrimitive.Title>
              <p className="flex items-center gap-2 text-xs text-white/65 tabular-nums">
                <time dateTime={item.photo.takenAt.toISOString()}>
                  {format(item.photo.takenAt, 'yyyy/M/d H:mm')}
                </time>
                <VisitMeta
                  worldInstanceId={
                    item.visit.worldInfo?.worldInstanceId ?? null
                  }
                  playerCount={visit.playerCount}
                />
              </p>
            </div>
            <div className="window-no-drag flex items-center">
              <ViewerButton label={t('common.copy')} onClick={actions.copy}>
                <Copy aria-hidden className="size-4.5" strokeWidth={1.7} />
              </ViewerButton>
              <ViewerButton
                label={t('common.contextMenu.showInExplorer')}
                onClick={actions.showInFolder}
              >
                <FolderOpen
                  aria-hidden
                  className="size-4.5"
                  strokeWidth={1.7}
                />
              </ViewerButton>
              <ViewerButton
                label={t('common.contextMenu.openInPhotoApp')}
                onClick={actions.openInPhotoApp}
              >
                <ExternalLink
                  aria-hidden
                  className="size-4.5"
                  strokeWidth={1.7}
                />
              </ViewerButton>
              <DialogPrimitive.Close asChild>
                <ViewerButton label={t('common.close')} className="ml-2">
                  <X aria-hidden className="size-5" strokeWidth={1.7} />
                </ViewerButton>
              </DialogPrimitive.Close>
            </div>
          </header>
          <div className="relative min-h-0 flex-1 px-4 pb-4">
            {/* 写真の外側を押すと閉じる。キーボードでは Esc と閉じるボタンが同じ役割を持つ。 */}
            <div
              role="presentation"
              className="grid size-full place-items-center"
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  onClose();
                }
              }}
            >
              {isUnavailable ? (
                <p role="alert" className="text-sm text-white/70">
                  {t('viewer.unavailable')}
                </p>
              ) : (
                <img
                  key={item.photo.id}
                  src={src ?? preview}
                  alt={
                    isPhotoLoaded(item.photo)
                      ? item.photo.fileNameWithExt.value
                      : ''
                  }
                  draggable={false}
                  className={cn(
                    'viewer-photo rounded-item object-contain',
                    !src && 'viewer-photo-preview',
                  )}
                  style={
                    {
                      '--photo-ratio':
                        item.photo.width / item.photo.height || 16 / 9,
                    } as React.CSSProperties
                  }
                />
              )}
            </div>
            {hasPrevious && (
              <ViewerButton
                label={t('viewer.previous')}
                onClick={() => onIndexChange(index - 1)}
                className="photo-overlay-control absolute top-1/2 left-6 size-11 -translate-y-1/2"
              >
                <ChevronLeft aria-hidden className="size-6" strokeWidth={1.7} />
              </ViewerButton>
            )}
            {hasNext && (
              <ViewerButton
                label={t('viewer.next')}
                onClick={() => onIndexChange(index + 1)}
                className="photo-overlay-control absolute top-1/2 right-6 size-11 -translate-y-1/2"
              >
                <ChevronRight
                  aria-hidden
                  className="size-6"
                  strokeWidth={1.7}
                />
              </ViewerButton>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
