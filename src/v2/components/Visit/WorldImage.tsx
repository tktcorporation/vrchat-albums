import { useState } from 'react';

import { cn } from '@/components/lib/utils';

import { useWorldInfo } from './useWorldInfo';

interface WorldImageProps {
  worldId: string | null;
  /** 小さい印には軽い画像、面を埋める場所には大きい画像を先に試す。 */
  size: 'small' | 'large';
  className?: string;
}

/** ワールド ID から、画像が届くまでの間に使う色相を決める。 */
const hueOf = (worldId: string): number =>
  Array.from(worldId).reduce(
    (hash, char) => (hash * 31 + char.charCodeAt(0)) % 360,
    7,
  );

/**
 * ワールドの絵。
 * 画像が無い・読めないときも場所を空けず、ワールドごとに決まった色の面を残す。
 */
export const WorldImage = ({ worldId, size, className }: WorldImageProps) => {
  const { data } = useWorldInfo(worldId);
  const [failed, setFailed] = useState<string[]>([]);
  // 真偽値を effect で戻すと、メモリにある画像の load が effect より先に届いて打ち消される。
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const candidates =
    size === 'small'
      ? [data?.thumbnailImageUrl, data?.imageUrl]
      : [data?.imageUrl, data?.thumbnailImageUrl];
  const src = candidates.find((url) => url && !failed.includes(url));

  return (
    <span
      aria-hidden
      className={cn('world-image block overflow-hidden', className)}
      style={
        worldId
          ? ({ '--world-hue': hueOf(worldId) } as React.CSSProperties)
          : undefined
      }
    >
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          className={cn(
            'size-full object-cover transition-opacity duration-300 motion-reduce:transition-none',
            loadedSrc === src ? 'opacity-100' : 'opacity-0',
          )}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailed((previous) => [...previous, src])}
        />
      )}
    </span>
  );
};
