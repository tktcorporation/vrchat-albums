import { Check } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { trpcReact } from '@/trpc';

import { useIntersectionObserver } from '../hooks/useIntersectionObserver';
import { usePhotoActions } from '../hooks/usePhotoActions';
import { usePhotoDrag } from '../hooks/usePhotoDrag';
import { useStalled } from '../hooks/useStalled';
import { useThumbnailState } from '../hooks/useThumbnailCache';
import { useI18n } from '../i18n/store';
import { usePhotoOpenMode } from '../stores/photoOpenMode';
import { isPhotoLoaded, type Photo } from '../types/photo';
import { showVisitCard } from './Visit/VisitCard';

interface PhotoTileProps {
  photo: Photo;
  /** 撮った訪問 */
  visitKey: string;
  /** どのワールドか分かっている */
  hasWorld: boolean;
  width: number;
  height: number;
  /** 選択した順番（1 から）。未選択は 0。 */
  selectionOrder: number;
  selectedCount: number;
  isMultiSelectMode: boolean;
  /** 写真のウィンドウで開く */
  onOpenInViewer: (photo: Photo) => void;
  onToggleSelect: (photo: Photo) => void;
  onCopySelected?: () => void;
  /** この写真をつかんだときに、アプリの外へ渡す写真の ID */
  getDragIds: (photo: Photo) => string[];
  dimmed?: boolean;
}

/** 一覧の写真 1 枚。押すと設定で選んだ方法で開き、左上の丸で複数選択に入る。つかむとアプリの外へ渡せる。 */
export const PhotoTile = memo(
  ({
    photo,
    visitKey,
    hasWorld,
    width,
    height,
    selectionOrder,
    selectedCount,
    isMultiSelectMode,
    onOpenInViewer,
    onToggleSelect,
    onCopySelected,
    getDragIds,
    dimmed = false,
  }: PhotoTileProps) => {
    const { t } = useI18n();
    const tileRef = useRef<HTMLDivElement>(null);
    const photoRef = useRef<HTMLButtonElement>(null);
    const wantsVisitCard = useRef(false);
    const isNear = useIntersectionObserver(tileRef, {
      threshold: 0,
      rootMargin: '200px',
    });
    const path = isPhotoLoaded(photo) ? photo.photoPath.value : '';
    const actions = usePhotoActions(path || null);
    const startDrag = usePhotoDrag();
    const { openMode } = usePhotoOpenMode();
    const { data: thumbnail, hasFailed } = useThumbnailState(path, isNear);
    // 読めなかった写真だけを読み直して、理由を確かめる。
    // 通り過ぎるだけの写真は読み直さないように、しばらく見えているときに限る。
    const shouldReread = useStalled(0, { active: hasFailed && isNear });
    const { data } = trpcReact.vrchatPhoto.getVRChatPhotoItemData.useQuery(
      path,
      {
        enabled: shouldReread && path !== '',
        staleTime: 1000 * 60 * 5,
      },
    );
    const { mutate: validatePath } =
      trpcReact.vrchatPhoto.validateVRChatPhotoPath.useMutation();
    const isMissing = data?.error === 'InputFileIsMissing';
    useEffect(() => {
      if (isMissing && path) {
        validatePath(path);
      }
    }, [isMissing, path, validatePath]);

    const src = thumbnail ?? data?.data ?? null;
    const [loaded, setLoaded] = useState(false);
    const isSelected = selectionOrder > 0;
    const name = isPhotoLoaded(photo) ? photo.fileNameWithExt.value : photo.id;

    return (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={tileRef}
            data-testid="photo-tile"
            data-photo-visit={visitKey}
            className={cn(
              'group/tile relative shrink-0 overflow-hidden rounded-media bg-muted transition-opacity duration-200 motion-reduce:transition-none',
              dimmed && 'opacity-25',
            )}
            style={{ width, height }}
            draggable={src !== null}
            onDragStart={(event) => startDrag(event, getDragIds(photo))}
          >
            <button
              ref={photoRef}
              type="button"
              aria-label={name}
              aria-pressed={isMultiSelectMode ? isSelected : undefined}
              // 切り抜いた写真は button の outline より手前に描かれるので、輪は ::after で写真に重ねる。
              className="absolute inset-0 outline-hidden after:pointer-events-none after:absolute after:inset-0 focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-ring"
              onClick={() => {
                if (isMultiSelectMode) {
                  onToggleSelect(photo);
                  return;
                }
                match(openMode)
                  .with('system', () => actions.openInPhotoApp())
                  .with('viewer', () => onOpenInViewer(photo))
                  .exhaustive();
              }}
            >
              {src && (
                <img
                  src={src}
                  alt=""
                  draggable={false}
                  decoding="async"
                  onLoad={() => setLoaded(true)}
                  className={cn(
                    'size-full object-cover transition-[opacity,clip-path] duration-200 motion-reduce:transition-none',
                    loaded ? 'opacity-100' : 'opacity-0',
                    isSelected
                      ? '[clip-path:inset(10px_round_var(--radius-item))]'
                      : '[clip-path:inset(0_round_var(--radius-media))]',
                  )}
                />
              )}
            </button>
            <button
              type="button"
              aria-label={t('common.contextMenu.selectPhoto')}
              aria-pressed={isSelected}
              className={cn(
                'absolute top-2 left-2 grid size-6 place-items-center rounded-full text-xs font-semibold transition-opacity duration-150 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                isSelected
                  ? 'bg-primary text-primary-foreground'
                  : 'photo-scrim border-[1.5px] border-white/85 text-transparent hover:text-white',
                isMultiSelectMode || isSelected
                  ? 'opacity-100'
                  : 'opacity-0 group-hover/tile:opacity-100',
              )}
              onClick={() => onToggleSelect(photo)}
            >
              {isSelected ? (
                selectionOrder
              ) : (
                <Check aria-hidden className="size-3.5" strokeWidth={3} />
              )}
            </button>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          onCloseAutoFocus={(event) => {
            // メニューが閉じ終わってから開く。先に開くと、メニューがフォーカスを取り返す。
            if (wantsVisitCard.current && photoRef.current) {
              event.preventDefault();
              showVisitCard(visitKey, photoRef.current);
            }
            wantsVisitCard.current = false;
          }}
        >
          <ContextMenuItem
            disabled={!path}
            onClick={() => onOpenInViewer(photo)}
          >
            {t('common.contextMenu.openInViewer')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!path} onClick={actions.openInPhotoApp}>
            {t('common.contextMenu.openInPhotoApp')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={!hasWorld}
            onClick={() => {
              wantsVisitCard.current = true;
            }}
          >
            {t('common.contextMenu.worldInfo')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={!path}
            onClick={() =>
              selectedCount > 1 && onCopySelected
                ? onCopySelected()
                : actions.copy()
            }
          >
            {selectedCount > 1
              ? t('gallery.copySelected').replace(
                  '{count}',
                  String(selectedCount),
                )
              : t('common.contextMenu.copyPhotoData')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!path} onClick={actions.showInFolder}>
            {t('common.contextMenu.showInExplorer')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  },
);

PhotoTile.displayName = 'PhotoTile';
