import { useEffect, useState } from 'react';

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
  const [loaded, setLoaded] = useState(false);
  const candidates =
    size === 'small'
      ? [data?.thumbnailImageUrl, data?.imageUrl]
      : [data?.imageUrl, data?.thumbnailImageUrl];
  const src = candidates.find((url) => url && !failed.includes(url));

  useEffect(() => {
    setLoaded(false);
  }, [src]);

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
            loaded ? 'opacity-100' : 'opacity-0',
          )}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed((previous) => [...previous, src])}
        />
      )}
    </span>
  );
};
