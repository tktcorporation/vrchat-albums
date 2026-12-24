import { format, parseISO } from 'date-fns';
import { ja } from 'date-fns/locale';
import {
  type FC,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';

import { useI18n } from '../../../i18n/store';
import type { GalleryDay } from '../dayGroups';
import {
  layoutTimelineMarks,
  TIMELINE_INSET,
  type TimelineMark,
  timelineIndexAt,
  timelineY,
} from './timelineMarks';

const TICK_WIDTH = {
  year: 'w-3.5 bg-foreground/60',
  month: 'w-2.5 bg-foreground/35',
  day: 'w-1.5 bg-foreground/35',
} as const satisfies Record<TimelineMark['kind'], string>;

interface DateJumpSidebarProps {
  /** 一覧に並んでいる順の日 */
  days: GalleryDay[];
  onJumpToDate: (dayIndex: number) => void;
  currentIndex?: number;
  className?: string;
  scrollContainer?: HTMLElement | null;
}

export const DateJumpSidebar: FC<DateJumpSidebarProps> = ({
  days,
  onJumpToDate,
  currentIndex,
  className,
  scrollContainer,
}) => {
  const { t, language } = useI18n();
  const formatDay = (key: string) =>
    language === 'ja'
      ? format(parseISO(key), 'yyyy年M月d日（E）', { locale: ja })
      : format(parseISO(key), 'EEE, MMM d, yyyy');
  const formatMark = ({ key, kind }: TimelineMark) =>
    match({ kind, language })
      .with({ kind: 'year' }, () => key.slice(0, 4))
      .with({ language: 'ja' }, () => `${Number(key.slice(5, 7))}月`)
      .with({ language: 'en' }, () => format(parseISO(key), 'MMM'))
      .exhaustive();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = sidebarRef.current;
    if (!element) {
      return;
    }
    const measure = () => setHeight(element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isHovering, setIsHovering] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // スクロール状態の検知
  useEffect(() => {
    if (!scrollContainer) {
      return;
    }

    const handleScroll = () => {
      setIsScrolling(true);
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
      scrollTimeoutRef.current = setTimeout(() => {
        setIsScrolling(false);
      }, 500);
    };

    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollContainer.removeEventListener('scroll', handleScroll);
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, [scrollContainer]);

  const dayKeys = useMemo(() => days.map(({ key }) => key), [days]);
  const marks = useMemo(
    () => layoutTimelineMarks(dayKeys, height),
    [dayKeys, height],
  );
  const currentDate =
    currentIndex === undefined ? null : (dayKeys[currentIndex] ?? null);
  const yOf = (index: number) => timelineY(index, dayKeys.length, height);
  // Y座標から最も近い日付インデックスを取得
  const getClosestDateIndex = useCallback(
    (clientY: number) => {
      const rect = sidebarRef.current?.getBoundingClientRect();
      return rect
        ? timelineIndexAt(clientY - rect.top, dayKeys.length, rect.height)
        : 0;
    },
    [dayKeys.length],
  );
  // スクラブ操作（ドラッグ中の位置更新）
  const handleScrub = useCallback(
    (clientY: number) => {
      const closestIndex = getClosestDateIndex(clientY);
      if (dayKeys[closestIndex]) {
        onJumpToDate(closestIndex);
      }
    },
    [dayKeys, getClosestDateIndex, onJumpToDate],
  );
  // ドラッグ開始（マウス）
  const handleMouseDown = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(true);
      handleScrub(e.clientY);
    },
    [handleScrub],
  );
  // タッチ開始
  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 1) {
        return;
      }
      e.preventDefault();
      setIsDragging(true);
      setIsHovering(true);
      const touch = e.touches[0];
      handleScrub(touch.clientY);
      if (sidebarRef.current) {
        const rect = sidebarRef.current.getBoundingClientRect();
        setHoverY(touch.clientY - rect.top);
        setHoveredIndex(getClosestDateIndex(touch.clientY));
      }
    },
    [getClosestDateIndex, handleScrub],
  );

  // ドラッグ・タッチ中の移動（グローバル）
  useEffect(() => {
    if (!isDragging) {
      return;
    }

    const handleMouseMove = (e: globalThis.MouseEvent) => {
      handleScrub(e.clientY);
      if (sidebarRef.current) {
        const rect = sidebarRef.current.getBoundingClientRect();
        setHoverY(e.clientY - rect.top);
        setHoveredIndex(getClosestDateIndex(e.clientY));
      }
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        return;
      }
      const touch = e.touches[0];
      handleScrub(touch.clientY);
      if (sidebarRef.current) {
        const rect = sidebarRef.current.getBoundingClientRect();
        setHoverY(touch.clientY - rect.top);
        setHoveredIndex(getClosestDateIndex(touch.clientY));
      }
    };
    const handleMouseUp = (e: globalThis.MouseEvent) => {
      setIsDragging(false);
      // バーの外で離したときは mouseleave が来ないので、ここで畳む。
      if (
        !(e.target instanceof Node && sidebarRef.current?.contains(e.target))
      ) {
        setIsHovering(false);
        setHoveredIndex(null);
        setHoverY(null);
      }
    };
    const handleTouchEnd = () => {
      setIsDragging(false);
      setIsHovering(false);
      setHoveredIndex(null);
      setHoverY(null);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('touchmove', handleTouchMove, { passive: true });
    document.addEventListener('touchend', handleTouchEnd);
    document.addEventListener('touchcancel', handleTouchEnd);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [isDragging, handleScrub, getClosestDateIndex]);

  // クリック位置から最も近い日付を見つける
  const handleSidebarClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      // ドラッグ中はクリックとして処理しない
      if (isDragging) {
        return;
      }

      const closestIndex = getClosestDateIndex(e.clientY);
      if (dayKeys[closestIndex]) {
        onJumpToDate(closestIndex);
      }

      // クリック後はスクロール状態をリセット（ホバー状態は維持）
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
      setIsScrolling(false);
    },
    [dayKeys, getClosestDateIndex, isDragging, onJumpToDate],
  );
  // 展開状態（ホバー、スクロール、ドラッグのいずれか）
  const isExpanded = isHovering || isScrolling || isDragging;
  const hoveredDate =
    hoveredIndex === null ? null : (dayKeys[hoveredIndex] ?? null);
  // 現在のインデックス（キーボードナビゲーション用）
  const currentDateIndex = useMemo(() => {
    if (!currentDate) {
      return 0;
    }
    return dayKeys.indexOf(currentDate);
  }, [currentDate, dayKeys]);
  // キーボードナビゲーション
  const handleKeyNavigation = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (dayKeys.length === 0) {
        return;
      }

      let targetIndex: number | null = null;

      match(e.key)
        .with('ArrowUp', () => {
          e.preventDefault();
          targetIndex = Math.max(0, currentDateIndex - 1);
        })
        .with('ArrowDown', () => {
          e.preventDefault();
          targetIndex = Math.min(dayKeys.length - 1, currentDateIndex + 1);
        })
        .with('Home', () => {
          e.preventDefault();
          targetIndex = 0;
        })
        .with('End', () => {
          e.preventDefault();
          targetIndex = dayKeys.length - 1;
        })
        .with('Enter', ' ', () => {
          e.preventDefault();
          const rect = sidebarRef.current?.getBoundingClientRect();
          if (rect) {
            const mockEvent = {
              clientY: rect.top + rect.height / 2,
            } as MouseEvent<HTMLDivElement>;
            handleSidebarClick(mockEvent);
          }
        })
        .otherwise(() => {});

      if (targetIndex !== null) {
        if (dayKeys[targetIndex]) {
          onJumpToDate(targetIndex);
        }
      }
    },
    [currentDateIndex, dayKeys, handleSidebarClick, onJumpToDate],
  );
  // スクロールバーのARIA値（パーセント）
  const ariaValueNow = useMemo(() => {
    if (dayKeys.length <= 1) {
      return 0;
    }
    return Math.round((currentDateIndex / (dayKeys.length - 1)) * 100);
  }, [currentDateIndex, dayKeys.length]);

  return (
    <div
      ref={sidebarRef}
      className={cn(
        'fixed right-0 top-13 bottom-0 transition-all duration-300 z-10',
        'focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        isExpanded ? 'w-18' : 'w-6',
        isDragging ? 'cursor-row-resize' : 'cursor-pointer',
        className,
      )}
      onClick={handleSidebarClick}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
      onKeyDown={handleKeyNavigation}
      role="slider"
      aria-label={t('gallery.jumpToDate')}
      aria-orientation="vertical"
      aria-valuenow={ariaValueNow}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={currentDate ? formatDay(currentDate) : undefined}
      tabIndex={0}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => {
        if (!isDragging) {
          setIsHovering(false);
          setHoveredIndex(null);
          setHoverY(null);
        }
      }}
      onMouseMove={(e) => {
        if (!sidebarRef.current || dayKeys.length === 0) {
          return;
        }

        const rect = sidebarRef.current.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;
        setHoverY(mouseY);

        // マウス位置に最も近い日付を見つける
        setHoveredIndex(getClosestDateIndex(e.clientY));
      }}
    >
      <div
        aria-hidden
        className={cn(
          'album-rail pointer-events-none absolute inset-y-0 right-0 w-18 transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none',
          !isExpanded && 'translate-x-2 opacity-0',
        )}
      >
        {marks.map((mark) => (
          <div
            key={mark.key}
            data-testid={`timeline-${mark.kind}`}
            className="absolute right-1.5 flex h-0 items-center gap-2"
            style={{ top: mark.y }}
          >
            {mark.labelled && (
              <span
                className={cn(
                  'text-xs tabular-nums',
                  mark.kind === 'year'
                    ? 'font-semibold text-foreground'
                    : 'text-muted-foreground',
                )}
              >
                {formatMark(mark)}
              </span>
            )}
            <span className="flex w-3.5 justify-end">
              <span className={cn('h-px', TICK_WIDTH[mark.kind])} />
            </span>
          </div>
        ))}
        {hoveredIndex !== null && (
          <div
            className="absolute right-1.5 h-0.5 w-3.5 -translate-y-1/2 bg-foreground"
            style={{ top: yOf(hoveredIndex) }}
          />
        )}
      </div>

      {/* 今見ている日。広げていない間も残す。 */}
      {currentDate !== null && (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute right-1.5 -translate-y-1/2 rounded-full transition-[width,height,background-color] duration-200 ease-out motion-reduce:transition-none',
            isExpanded ? 'h-0.75 w-4 bg-primary' : 'h-7 w-1 bg-foreground/35',
          )}
          style={{ top: yOf(currentDateIndex) }}
        />
      )}

      {/* 日付はマウスに付いて動く。目盛りの文字に重ならない左側に出す。 */}
      {hoveredDate && hoverY !== null && (
        <div
          aria-hidden
          className="album-glass pointer-events-none absolute right-19 -translate-y-1/2 rounded-item px-2.5 py-1.5 text-sm font-medium whitespace-nowrap text-foreground tabular-nums"
          style={{
            top: `clamp(${TIMELINE_INSET}px, ${hoverY}px, calc(100% - ${TIMELINE_INSET}px))`,
          }}
        >
          {formatDay(hoveredDate)}
        </div>
      )}
    </div>
  );
};
