import { useVirtualizer } from '@tanstack/react-virtual';
import { memo, useCallback, useEffect, useRef } from 'react';

import { cn } from '@/components/lib/utils';

import { useThumbnail } from '../hooks/useThumbnailCache';
import type { ViewerPhoto } from './session';

const THUMB_HEIGHT = 52;
const THUMB_GAP = 4;
/** 別の訪問の写真に移るところで空ける幅 */
const VISIT_GAP = 14;

/** 極端に細長い写真も押せて、横長の写真が場所を取りすぎない幅にする。 */
const thumbWidth = ({ width, height }: ViewerPhoto): number =>
  Math.round(
    THUMB_HEIGHT * Math.min(1.6, Math.max(0.6, width / height || 1.6)),
  );

const Thumb = ({
  photo,
  isCurrent,
  onSelect,
}: {
  photo: ViewerPhoto;
  isCurrent: boolean;
  onSelect: () => void;
}) => {
  const src = useThumbnail(photo.path);
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={photo.name}
      aria-current={isCurrent || undefined}
      onClick={onSelect}
      className={cn(
        'block overflow-hidden rounded-media bg-foreground/8 transition-opacity duration-150 motion-reduce:transition-none',
        isCurrent
          ? 'outline-2 outline-offset-2 outline-foreground'
          : 'opacity-55 hover:opacity-100',
      )}
      style={{ width: thumbWidth(photo), height: THUMB_HEIGHT }}
    >
      {src && (
        <img
          src={src}
          alt=""
          draggable={false}
          className="size-full object-cover"
        />
      )}
    </button>
  );
};

/** 前後の写真を 1 列に並べ、押すとその写真へ移る。訪問の変わり目は少し広く空ける。 */
export const Filmstrip = memo(function Filmstrip({
  photos,
  index,
  onSelect,
}: {
  photos: readonly ViewerPhoto[];
  index: number;
  onSelect: (index: number) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const getItemKey = useCallback((item: number) => photos[item].id, [photos]);
  const virtualizer = useVirtualizer({
    horizontal: true,
    count: photos.length,
    getScrollElement: () => scrollRef.current,
    getItemKey,
    estimateSize: (item) =>
      thumbWidth(photos[item]) +
      (photos[item + 1] && photos[item + 1].visit !== photos[item].visit
        ? VISIT_GAP
        : THUMB_GAP),
    overscan: 6,
    paddingStart: 12,
    paddingEnd: 12,
  });
  // 写真を消すと後ろの写真が詰まるので、覚えている幅を測り直す。
  useEffect(() => virtualizer.measure(), [photos, virtualizer]);
  // ウィンドウの幅を変えたときも、見ている写真を列の中央に置き直す。
  const stripWidth = virtualizer.scrollRect?.width;
  useEffect(() => {
    virtualizer.scrollToIndex(index, { align: 'center' });
  }, [index, stripWidth, virtualizer]);

  return (
    <div
      ref={scrollRef}
      data-testid="filmstrip"
      className="scrollbar-none overflow-x-auto overflow-y-hidden py-1.5"
      onWheel={(event) => {
        if (event.deltaX === 0) {
          event.currentTarget.scrollLeft += event.deltaY;
        }
      }}
    >
      <div
        className="relative mx-auto"
        style={{ width: virtualizer.getTotalSize(), height: THUMB_HEIGHT }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            className="absolute top-0"
            style={{ left: item.start }}
          >
            <Thumb
              photo={photos[item.index]}
              isCurrent={item.index === index}
              onSelect={() => onSelect(item.index)}
            />
          </div>
        ))}
      </div>
    </div>
  );
});
