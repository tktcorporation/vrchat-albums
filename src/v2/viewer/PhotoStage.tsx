import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { cn } from '@/components/lib/utils';
import { trpcReact } from '@/trpc';

import { useDebounce } from '../hooks/useDebounce';
import { usePhotoDrag } from '../hooks/usePhotoDrag';
import { useThumbnail } from '../hooks/useThumbnailCache';
import { useI18n } from '../i18n/store';
import { isMac } from '../lib/platform';
import type { ViewerPhoto } from './session';
import {
  type Frame,
  panBy,
  type Point,
  scaleOf,
  settle,
  type Size,
  toggleActualSize,
  type View,
  zoomBy,
} from './zoom';

/** 矢印キーを押し続けている間は元の写真を読まず、止まってから読む。 */
const ORIGINAL_PHOTO_DELAY_MS = 120;
/** 元の大きさの写真は 1 枚が数 MB あるため、見ている写真と前後の 1 枚から外れたらすぐに手放す。 */
const ORIGINAL_PHOTO_CACHE_MS = 1000;
/** ホイールの移動量 100 で約 1.28 倍になる */
const WHEEL_ZOOM_RATE = 0.0025;
/** つまむ操作は移動量が小さく届くので、その分だけ強く効かせる */
const PINCH_ZOOM_RATE = 0.01;
/** Ctrl を押したホイールもつまむ操作と同じ形で届き、1 目盛りの移動量が大きい。1 目盛りで約 1.28 倍に抑える */
const PINCH_DELTA_LIMIT = 25;

/** 表示する領域の大きさ。測るまでは null */
const useSize = (ref: React.RefObject<HTMLElement | null>): Size | null => {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width > 0 && height > 0) {
        setSize((previous) =>
          previous?.width === width && previous.height === height
            ? previous
            : { width, height },
        );
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
};

/** 画面の解像度の倍率。倍率の違う画面へウィンドウを移すと変わる。 */
const usePixelRatio = (): number => {
  const [ratio, setRatio] = useState(window.devicePixelRatio);
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${ratio}dppx)`);
    const update = () => setRatio(window.devicePixelRatio);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [ratio]);
  return ratio;
};

interface PhotoStageProps {
  photo: ViewerPhoto;
  /** 先に読んでおく前後の写真の場所 */
  neighborPaths: readonly string[];
  rotation: number;
  /** ゴミ箱へ移している途中か。薄くして、受け付けたことを示す */
  isLeaving: boolean;
  view: View;
  onViewChange: Dispatch<SetStateAction<View>>;
  /** 倍率の計算に要る寸法。測り終えるまでは null を知らせる */
  onFrameChange: (frame: Frame | null) => void;
  /** 写真の上に重ねる操作。この上でもホイールで拡大できる */
  children: ReactNode;
}

/**
 * 写真を 1 枚見せる面。ホイールで拡大し、ダブルクリックで等倍と行き来する。
 * つかむと、全体を見せている間はアプリの外へ渡し、拡大している間は見る場所を動かす。
 */
export const PhotoStage = ({
  photo,
  neighborPaths,
  rotation,
  isLeaving,
  view,
  onViewChange,
  onFrameChange,
  children,
}: PhotoStageProps) => {
  const { t } = useI18n();
  const stageRef = useRef<HTMLDivElement>(null);
  const stage = useSize(stageRef);
  const pixelRatio = usePixelRatio();
  const isSettled =
    useDebounce(photo.path, ORIGINAL_PHOTO_DELAY_MS) === photo.path;
  const preview = useThumbnail(photo.path);
  const [{ data: original, isError }] = trpcReact.useQueries((query) =>
    [photo.path, ...neighborPaths].map((path) =>
      query.vrchatPhoto.getVRChatPhotoOriginal(path, {
        enabled: isSettled,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: ORIGINAL_PHOTO_CACHE_MS,
      }),
    ),
  );
  // 記録された大きさと実際のファイルが違うときは、読めた写真の大きさを使う。
  const [loaded, setLoaded] = useState<{ id: string; size: Size } | null>(null);
  const size =
    loaded?.id === photo.id
      ? loaded.size
      : { width: photo.width || 16, height: photo.height || 9 };
  const { width, height } = size;

  const [frame, setFrame] = useState<Frame | null>(null);
  useLayoutEffect(() => {
    const next = stage && {
      photo: { width, height },
      stage,
      rotation,
      pixelRatio,
    };
    setFrame(next);
    onFrameChange(next);
    if (next) {
      onViewChange((current) => settle(current, next));
    }
  }, [stage, width, height, rotation, pixelRatio, onFrameChange, onViewChange]);

  // ホイールの既定の動作（ページの拡大）を止めるため、passive でないリスナーを自分で付ける。
  useEffect(() => {
    const element = stageRef.current;
    if (!element || !frame) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      // トラックパッドのつまむ操作は、Ctrl を押したホイールとして届く。
      const isPinch = event.ctrlKey;
      // 1 行単位で届く環境では、1 行を 40px とみなす。
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : 1;
      const delta = { x: event.deltaX * unit, y: event.deltaY * unit };
      // macOS では 2 本指のスクロールで移動し、つまんで拡大するのが標準の操作になる。
      if (isMac && !isPinch) {
        onViewChange((current) =>
          panBy(current, { x: -delta.x, y: -delta.y }, frame),
        );
        return;
      }
      const exponent = isPinch
        ? PINCH_ZOOM_RATE *
          Math.min(PINCH_DELTA_LIMIT, Math.max(-PINCH_DELTA_LIMIT, delta.y))
        : WHEEL_ZOOM_RATE * delta.y;
      const anchor = anchorOf(event, element);
      onViewChange((current) =>
        zoomBy(current, Math.exp(-exponent), frame, anchor),
      );
    };
    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [frame, onViewChange]);

  /**
   * 続けて押したうちの、1 回目を押したときの写真。
   * 送るボタンを 2 度押すと、2 回目は替わった後の写真に届くので、拡大の操作とみなさない。
   */
  const firstClicked = useRef<string | null>(null);
  /** つかんでいる間の、直前のポインターの位置 */
  const dragFrom = useRef<Point>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const canPan = view.scale !== 'fit';
  const startDrag = usePhotoDrag();
  const src = original?.data ?? null;
  const isUnavailable = isError || Boolean(original?.error);
  const image = src ?? preview;

  return (
    <div
      ref={stageRef}
      role="presentation"
      data-testid="photo-stage"
      className={cn(
        'relative size-full touch-none overflow-hidden select-none',
        canPan && (isDragging ? 'cursor-grabbing' : 'cursor-grab'),
      )}
      onClick={(event) => {
        if (event.detail === 1) {
          firstClicked.current = photo.id;
        }
      }}
      onDoubleClick={(event) => {
        if (frame && firstClicked.current === photo.id) {
          const anchor = anchorOf(event, event.currentTarget);
          onViewChange((current) => toggleActualSize(current, frame, anchor));
        }
      }}
      onPointerDown={(event) => {
        if (event.button === 0 && canPan) {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragFrom.current = { x: event.clientX, y: event.clientY };
          setIsDragging(true);
        }
      }}
      onPointerMove={(event) => {
        if (isDragging && frame) {
          // movementX/Y は画面の拡大率によって単位が変わるため、位置の差から求める。
          const { clientX: x, clientY: y } = event;
          const delta = {
            x: x - dragFrom.current.x,
            y: y - dragFrom.current.y,
          };
          dragFrom.current = { x, y };
          onViewChange((current) => panBy(current, delta, frame));
        }
      }}
      onPointerUp={() => setIsDragging(false)}
      onPointerCancel={() => setIsDragging(false)}
    >
      {isUnavailable ? (
        <p
          role="alert"
          className="grid size-full place-items-center px-8 text-center text-sm text-muted-foreground"
        >
          {t('viewer.unavailable')}
        </p>
      ) : (
        frame &&
        image && (
          <img
            key={photo.id}
            src={image}
            alt={photo.name}
            draggable={!canPan}
            onDragStart={(event) => startDrag(event, [photo.id])}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (src) {
                setLoaded({
                  id: photo.id,
                  size: { width: naturalWidth, height: naturalHeight },
                });
              }
            }}
            className={cn(
              'absolute top-1/2 left-1/2 max-w-none',
              // 小さい写真を引き伸ばしている間は、粗さが見えないようにぼかす。
              !src && 'blur-sm',
              isLeaving && 'opacity-30',
            )}
            style={{
              width: width * scaleOf(view, frame),
              height: height * scaleOf(view, frame),
              transform: `translate(-50%, -50%) translate(${view.offset.x}px, ${view.offset.y}px) rotate(${rotation}deg)`,
            }}
          />
        )
      )}
      {children}
    </div>
  );
};

/** ポインターの位置を、領域の中心からのずれで表す。 */
const anchorOf = (
  { clientX, clientY }: { clientX: number; clientY: number },
  element: HTMLElement,
): Point => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: clientX - left - width / 2, y: clientY - top - height / 2 };
};
