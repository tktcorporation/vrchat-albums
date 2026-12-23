import { format, parseISO } from 'date-fns';
import { ja } from 'date-fns/locale';
import {
  type FC,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';

import { useI18n } from '../../../i18n/store';
import type { GalleryDay } from '../dayGroups';

interface DateSummary {
  /** `yyyy-MM-dd` */
  date: string;
  photoCount: number;
}

interface MonthSummary {
  yearMonth: string; // 'YYYY-MM'
  year: string;
  month: string;
  label: string; // 'M月'
  photoCount: number;
  dateCount: number;
  firstDateIndex: number; // dateSummaries内の最初の日付のインデックス
  isFirstOfYear: boolean;
}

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
  const formatDay = (key: string, style: 'short' | 'long') => {
    const date = parseISO(key);
    return language === 'ja'
      ? format(date, style === 'long' ? 'yyyy年M月d日' : 'M月d日（E）', {
          locale: ja,
        })
      : format(date, style === 'long' ? 'MMMM d, yyyy' : 'EEE, MMM d');
  };
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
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

  const dateSummaries = useMemo<DateSummary[]>(
    () => days.map(({ key, photoCount }) => ({ date: key, photoCount })),
    [days],
  );
  // 月サマリーを生成（月単位のセグメント表示用）
  const monthSummaries = useMemo<MonthSummary[]>(() => {
    const monthMap = new Map<
      string,
      { photoCount: number; dateIndices: number[] }
    >();

    dateSummaries.forEach((summary, index) => {
      const yearMonth = summary.date.slice(0, 7); // 'YYYY-MM'
      const existing = monthMap.get(yearMonth) ?? {
        photoCount: 0,
        dateIndices: [],
      };
      existing.photoCount += summary.photoCount;
      existing.dateIndices.push(index);
      monthMap.set(yearMonth, existing);
    });

    let lastYear: string | null = null;
    const sortedYearMonths = [...monthMap.keys()].toSorted().toReversed();

    return sortedYearMonths.flatMap((yearMonth) => {
      const [year, month] = yearMonth.split('-');
      const data = monthMap.get(yearMonth);
      if (!data) {
        return [];
      }

      const isFirstOfYear = year !== lastYear;
      lastYear = year;

      return [
        {
          yearMonth,
          year,
          month,
          label:
            language === 'ja'
              ? `${Number.parseInt(month, 10)}月`
              : format(parseISO(`${yearMonth}-01`), 'MMM'),
          photoCount: data.photoCount,
          dateCount: data.dateIndices.length,
          firstDateIndex: Math.min(...data.dateIndices),
          isFirstOfYear,
        },
      ];
    });
  }, [dateSummaries, language]);
  // 現在表示中の日付
  const currentDate =
    currentIndex === undefined ? null : (days[currentIndex]?.key ?? null);
  // 水平ラインインジケーターの位置（currentDateと同期）
  const indicatorPosition = useMemo(() => {
    if (!currentDate) {
      return 10;
    }
    const index = dateSummaries.findIndex((s) => s.date === currentDate);
    if (index === -1) {
      return 10;
    }
    if (dateSummaries.length <= 1) {
      return 50;
    }
    const paddingPercent = 10;
    const usableRange = 100 - paddingPercent * 2;
    return paddingPercent + (index / (dateSummaries.length - 1)) * usableRange;
  }, [currentDate, dateSummaries]);
  // 日付の位置を計算（パディングを考慮した配置）
  const getDatePosition = useCallback(
    (index: number) => {
      if (dateSummaries.length <= 1) {
        return 50;
      }
      const paddingPercent = 10;
      const usableRange = 100 - paddingPercent * 2;
      return (
        paddingPercent + (index / (dateSummaries.length - 1)) * usableRange
      );
    },
    [dateSummaries.length],
  );
  // Y座標から最も近い日付インデックスを取得
  const getClosestDateIndex = useCallback(
    (clientY: number) => {
      if (!sidebarRef.current || dateSummaries.length === 0) {
        return 0;
      }

      const rect = sidebarRef.current.getBoundingClientRect();
      const clickY = clientY - rect.top;
      const clickPercent = (clickY / rect.height) * 100;

      let closestIndex = 0;
      let minDistance = Number.POSITIVE_INFINITY;

      dateSummaries.forEach((_, index) => {
        const datePercent = getDatePosition(index);
        const distance = Math.abs(datePercent - clickPercent);
        if (distance < minDistance) {
          minDistance = distance;
          closestIndex = index;
        }
      });

      return closestIndex;
    },
    [dateSummaries, getDatePosition],
  );
  // スクラブ操作（ドラッグ中の位置更新）
  const handleScrub = useCallback(
    (clientY: number) => {
      const closestIndex = getClosestDateIndex(clientY);
      if (dateSummaries[closestIndex]) {
        onJumpToDate(closestIndex);
      }
    },
    [dateSummaries, getClosestDateIndex, onJumpToDate],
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
      }
    },
    [handleScrub],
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
      }
    };
    const handleMouseUp = () => {
      setIsDragging(false);
    };
    const handleTouchEnd = () => {
      setIsDragging(false);
      setIsHovering(false);
      setHoveredDate(null);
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
  }, [isDragging, handleScrub]);

  // クリック位置から最も近い日付を見つける
  const handleSidebarClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      // ドラッグ中はクリックとして処理しない
      if (isDragging) {
        return;
      }

      const closestIndex = getClosestDateIndex(e.clientY);
      if (dateSummaries[closestIndex]) {
        onJumpToDate(closestIndex);
      }

      // クリック後はスクロール状態をリセット（ホバー状態は維持）
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
      setIsScrolling(false);
    },
    [dateSummaries, getClosestDateIndex, isDragging, onJumpToDate],
  );
  // 展開状態（ホバー、スクロール、ドラッグのいずれか）
  const isExpanded = isHovering || isScrolling || isDragging;
  // 現在のインデックス（キーボードナビゲーション用）
  const currentDateIndex = useMemo(() => {
    if (!currentDate) {
      return 0;
    }
    return dateSummaries.findIndex((s) => s.date === currentDate);
  }, [currentDate, dateSummaries]);
  // キーボードナビゲーション
  const handleKeyNavigation = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (dateSummaries.length === 0) {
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
          targetIndex = Math.min(
            dateSummaries.length - 1,
            currentDateIndex + 1,
          );
        })
        .with('Home', () => {
          e.preventDefault();
          targetIndex = 0;
        })
        .with('End', () => {
          e.preventDefault();
          targetIndex = dateSummaries.length - 1;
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
        if (dateSummaries[targetIndex]) {
          onJumpToDate(targetIndex);
        }
      }
    },
    [currentDateIndex, dateSummaries, handleSidebarClick, onJumpToDate],
  );
  // スクロールバーのARIA値（パーセント）
  const ariaValueNow = useMemo(() => {
    if (dateSummaries.length <= 1) {
      return 0;
    }
    return Math.round((currentDateIndex / (dateSummaries.length - 1)) * 100);
  }, [currentDateIndex, dateSummaries.length]);

  return (
    <div
      ref={sidebarRef}
      className={cn(
        'fixed right-0 top-13 bottom-0 transition-all duration-300 z-10',
        'focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        isExpanded ? 'w-24' : 'w-6',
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
      aria-valuetext={currentDate ? formatDay(currentDate, 'long') : undefined}
      tabIndex={0}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => {
        if (!isDragging) {
          setIsHovering(false);
          setHoveredDate(null);
          setHoverY(null);
        }
      }}
      onMouseMove={(e) => {
        if (!sidebarRef.current || dateSummaries.length === 0) {
          return;
        }

        const rect = sidebarRef.current.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;
        setHoverY(mouseY);

        // マウス位置に最も近い日付を見つける
        const closestIndex = getClosestDateIndex(e.clientY);
        setHoveredDate(dateSummaries[closestIndex]?.date || null);
      }}
    >
      {/* スクロール位置インジケーター - 常時表示 */}
      <div
        className={cn(
          'absolute right-1 rounded-full',
          'transition-all duration-200 ease-out',
          isExpanded ? 'h-1 w-8 bg-primary' : 'h-4 w-1 bg-muted-foreground/50',
        )}
        style={{
          top: `${indicatorPosition}%`,
          transform: 'translateY(-50%)',
        }}
      />

      {/* タイムライン - スライドイン + 透明度アニメーション */}
      <div
        className={cn(
          'absolute right-0 w-24 h-full py-12',
          'transition-all duration-300 ease-out',
          isExpanded
            ? 'opacity-100 translate-x-0'
            : 'opacity-0 translate-x-2 pointer-events-none',
        )}
      >
        {/* 月セグメントと年ラベル - Google Photo風 */}
        {monthSummaries.map((monthSummary) => (
          <div
            key={`month-${monthSummary.yearMonth}`}
            className="absolute left-0 right-0 z-10 pointer-events-none"
            style={{ top: `${getDatePosition(monthSummary.firstDateIndex)}%` }}
          >
            {isExpanded && (
              <div
                className="absolute right-3 -translate-y-1/2 flex items-center gap-1"
                style={{ top: '50%' }}
              >
                {/* 年ラベル（年の最初の月のみ表示） */}
                {monthSummary.isFirstOfYear && (
                  <span className="album-glass rounded-full px-2 py-0.5 text-xs font-medium text-foreground tabular-nums">
                    {monthSummary.year}
                  </span>
                )}
                {/* 月ラベル */}
                <span className="text-xs text-muted-foreground">
                  {monthSummary.label}
                </span>
              </div>
            )}
          </div>
        ))}

        {/* 各日付のビジュアル表現 */}
        {dateSummaries.map((summary, index) => {
          const isCurrentDate = currentDate === summary.date;
          const isHovered = hoveredDate === summary.date;

          return (
            <div
              key={summary.date}
              className="absolute right-2 z-20 pointer-events-none"
              style={{
                top: `${getDatePosition(index)}%`,
                transform: 'translateY(-50%)',
              }}
            >
              {/* 日付のドット - Google Photo風の均一サイズ */}
              <div className="relative">
                <div
                  className={cn(
                    'w-1 h-1 rounded-full transition-all duration-300',
                    (() => {
                      if (isCurrentDate) {
                        return 'bg-primary scale-150';
                      }
                      if (isHovered) {
                        return 'bg-foreground/80 scale-125';
                      }
                      return 'bg-foreground/30';
                    })(),
                  )}
                />
              </div>
            </div>
          );
        })}

        {/* ホバー時の日付ラベル - マウス位置に追従 */}
        {isExpanded && hoveredDate && hoverY !== null && (
          <div
            className={cn(
              'absolute right-6 z-30 pointer-events-none',
              'album-glass rounded-full px-3 py-1.5 text-sm font-medium text-foreground tabular-nums',
              'whitespace-nowrap',

              'transition-opacity duration-100',
            )}
            style={{
              top: hoverY,
              transform: 'translateY(-50%)',
            }}
          >
            {formatDay(hoveredDate, 'short')}
          </div>
        )}
      </div>
    </div>
  );
};
