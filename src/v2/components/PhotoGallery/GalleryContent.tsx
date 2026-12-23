import { useVirtualizer } from '@tanstack/react-virtual';
import { format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { Images, SearchX } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { match } from 'ts-pattern';

import { Button } from '@/components/ui/button';

import { useContainerWidth } from '../../hooks/useContainerWidth';
import type { UseLoadingStateResult } from '../../hooks/useLoadingState';
import { useThumbnailCache } from '../../hooks/useThumbnailCache';
import { useI18n } from '../../i18n/store';
import {
  type GalleryLayout,
  useGalleryLayout,
} from '../../stores/galleryLayout';
import { isPhotoLoaded, type Photo } from '../../types/photo';
import type { ValidWidth } from '../../types/validWidth';
import { AppHeader } from '../AppHeader';
import { CenteredMessage } from '../CenteredMessage';
import type { PhotoGalleryData } from '../PhotoGallery';
import { PhotoViewer, type ViewerItem } from '../PhotoViewer';
import { DateJumpSidebar } from './DateJumpSidebar';
import { type GalleryDay, groupVisitsByDay } from './dayGroups';
import { DAY_HEADING_HEIGHT, layoutDay } from './dayLayout';
import { DaySection, type PhotoInteraction } from './DaySection';
import { GalleryErrorBoundary } from './GalleryErrorBoundary';
import { GallerySkeleton } from './GallerySkeleton';
import type { GroupedPhotos } from './useGroupPhotos';

/** 一覧の左右の余白 */
const GALLERY_PADDING = 24;
/** 画面の上下に先に描いておく日数 */
const OVERSCAN_DAYS = 2;
/** サムネイルを先に読む日数と枚数 */
const PREFETCH_DAYS = 3;
const PREFETCH_MAX_PHOTOS = 120;

interface GalleryContentProps extends Pick<
  UseLoadingStateResult,
  'isLoadingGrouping'
> {
  searchPending?: boolean;
  /** 訪問ごとにまとめた写真（検索で絞り込み済み） */
  groupedPhotos: GroupedPhotos;
  /** 選択した写真の ID（選択した順） */
  selectedPhotos: string[];
  setSelectedPhotos: (
    update: string[] | ((prev: string[]) => string[]),
  ) => void;
  isMultiSelectMode: boolean;
  setIsMultiSelectMode: (value: boolean) => void;
  galleryData?: PhotoGalleryData;
}

interface DayListProps {
  width: ValidWidth;
  days: GalleryDay[];
  layout: GalleryLayout;
  interaction: PhotoInteraction;
  onClearSelection: () => void;
  /** 画面の上端にある日が変わったとき。見出しが隠れているかも伝える。 */
  onTopDayChange: (top: TopDay | null) => void;
}

interface TopDay {
  date: Date;
  isHeadingHidden: boolean;
}

/** 日ごとの一覧。画面の近くの日だけを描く。 */
const DayList = memo(
  ({
    width,
    days,
    layout,
    interaction,
    onClearSelection,
    onTopDayChange,
  }: DayListProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const [scrollElement, setScrollElement] = useState<HTMLElement | null>(
      null,
    );
    const { prefetchThumbnails } = useThumbnailCache();
    // 見積もりと描画に同じ配置を使うため、全日分を 1 度だけ計算して持つ。
    const layouts = useMemo(
      () => days.map((day) => layoutDay(day, width, layout)),
      [days, width, layout],
    );
    const layoutsRef = useRef(layouts);
    layoutsRef.current = layouts;

    const virtualizer = useVirtualizer({
      count: days.length,
      getItemKey: useCallback((index: number) => days[index].key, [days]),
      getScrollElement: () => scrollRef.current,
      estimateSize: useCallback(
        (index: number) => layoutsRef.current[index].height,
        [],
      ),
      overscan: OVERSCAN_DAYS,
    });

    useEffect(() => {
      virtualizer.measure();
    }, [layouts, virtualizer]);

    const virtualDays = virtualizer.getVirtualItems();
    const firstIndex = virtualDays[0]?.index ?? 0;
    const lastIndex = virtualDays.at(-1)?.index ?? -1;
    useEffect(() => {
      const paths = days
        .slice(firstIndex, lastIndex + 1 + PREFETCH_DAYS)
        .flatMap(({ visits }) => visits.flatMap(({ photos }) => photos))
        .slice(0, PREFETCH_MAX_PHOTOS)
        .flatMap((photo) =>
          isPhotoLoaded(photo) ? photo.photoPath.value : [],
        );
      if (paths.length > 0) {
        prefetchThumbnails(paths);
      }
    }, [days, firstIndex, lastIndex, prefetchThumbnails]);

    // Chromium は scrollTop を物理ピクセルに丸めるため、境目では 1px 下の日を採る。
    const topItem = virtualizer.getVirtualItemForOffset(
      (virtualizer.scrollOffset ?? 0) + 1,
    );
    const topIndex = topItem?.index;
    const isHeadingHidden =
      topItem !== undefined &&
      (virtualizer.scrollOffset ?? 0) > topItem.start + DAY_HEADING_HEIGHT / 2;
    useEffect(() => {
      onTopDayChange(
        topIndex === undefined || !days[topIndex]
          ? null
          : { date: days[topIndex].date, isHeadingHidden },
      );
    }, [days, topIndex, isHeadingHidden, onTopDayChange]);

    const handleJump = useCallback(
      (index: number) => {
        virtualizer.scrollToIndex(index, { behavior: 'auto', align: 'start' });
      },
      [virtualizer],
    );

    return (
      <>
        <div
          ref={(node) => {
            scrollRef.current = node;
            setScrollElement(node);
          }}
          role="presentation"
          data-testid="gallery-scroll"
          className="scrollbar-none min-h-0 flex-1 overflow-y-auto"
          data-under-toolbar=""
          style={{ paddingInline: GALLERY_PADDING }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onClearSelection();
            }
          }}
        >
          <div
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualDays.map(({ index, key, start }) => (
              // sticky の一覧が効くように、transform ではなく top で置く。
              <div
                key={key}
                className="absolute inset-x-0"
                style={{ top: start }}
              >
                <DaySection
                  day={days[index]}
                  layout={layouts[index]}
                  interaction={interaction}
                />
              </div>
            ))}
          </div>
        </div>
        <DateJumpSidebar
          days={days}
          onJumpToDate={handleJump}
          currentIndex={topIndex}
          scrollContainer={scrollElement}
        />
      </>
    );
  },
);

DayList.displayName = 'DayList';

/**
 * 写真の一覧。
 * 訪問を日ごとにまとめ、設定で選んだ並べ方で見せる。写真を押すとアプリ内のビューアを開く。
 */
const GalleryContent = memo(
  ({
    isLoadingGrouping,
    searchPending,
    groupedPhotos,
    selectedPhotos,
    setSelectedPhotos,
    isMultiSelectMode,
    setIsMultiSelectMode,
    galleryData,
  }: GalleryContentProps) => {
    const { t, language } = useI18n();
    const { layout } = useGalleryLayout();
    const { containerRef, widthState } = useContainerWidth(GALLERY_PADDING * 2);
    const [topDay, setTopDay] = useState<TopDay | null>(null);
    const [viewerPhotoId, setViewerPhotoId] = useState<string | null>(null);
    const days = useMemo(
      () => groupVisitsByDay(groupedPhotos),
      [groupedPhotos],
    );
    const viewerItems = useMemo<ViewerItem[]>(
      () =>
        days.flatMap(({ visits }) =>
          visits.flatMap((visit) =>
            visit.photos.map((photo) => ({ photo, visit })),
          ),
        ),
      [days],
    );
    const viewerIndex =
      viewerPhotoId === null
        ? -1
        : viewerItems.findIndex(({ photo }) => photo.id === viewerPhotoId);
    const handleTopDayChange = useCallback((next: TopDay | null) => {
      setTopDay((previous) =>
        previous?.date.getTime() === next?.date.getTime() &&
        previous?.isHeadingHidden === next?.isHeadingHidden
          ? previous
          : next,
      );
    }, []);
    const handleClearSelection = useCallback(() => {
      setSelectedPhotos([]);
      setIsMultiSelectMode(false);
    }, [setSelectedPhotos, setIsMultiSelectMode]);
    const handleToggleSelect = useCallback(
      (photo: Photo) => {
        setIsMultiSelectMode(true);
        setSelectedPhotos((previous) =>
          previous.includes(photo.id)
            ? previous.filter((id) => id !== photo.id)
            : [...previous, photo.id],
        );
      },
      [setIsMultiSelectMode, setSelectedPhotos],
    );
    const onCopySelected = galleryData?.onCopySelected;
    const copySelectedRef = useRef(onCopySelected);
    copySelectedRef.current = onCopySelected;
    const interaction = useMemo<PhotoInteraction>(
      () => ({
        selectionOrder: new Map(
          selectedPhotos.map((id, index) => [id, index + 1]),
        ),
        isMultiSelectMode,
        onOpen: (photo) => setViewerPhotoId(photo.id),
        onToggleSelect: handleToggleSelect,
        onCopySelected: () => copySelectedRef.current?.(),
      }),
      [selectedPhotos, isMultiSelectMode, handleToggleSelect],
    );
    const title = topDay
      ? match({
          ja: language === 'ja',
          // 帯の並べ方では日付の見出しが流れて消えるため、代わりに上の題名が日まで示す。
          day: layout === 'band' && topDay.isHeadingHidden,
        })
          .with({ ja: true, day: false }, () =>
            format(topDay.date, 'yyyy年M月', { locale: ja }),
          )
          .with({ ja: true, day: true }, () =>
            format(topDay.date, 'yyyy年M月d日', { locale: ja }),
          )
          .with({ ja: false, day: false }, () =>
            format(topDay.date, 'MMMM yyyy'),
          )
          .with({ ja: false, day: true }, () =>
            format(topDay.date, 'MMMM d, yyyy'),
          )
          .exhaustive()
      : undefined;

    if (isLoadingGrouping) {
      return <GallerySkeleton />;
    }

    const isSearching = Boolean(galleryData?.searchQuery);

    return (
      <GalleryErrorBoundary>
        {galleryData && (
          <AppHeader {...galleryData} title={title} showGalleryControls />
        )}
        <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
          {days.length === 0
            ? match({ isSearching, searchPending: Boolean(searchPending) })
                .with({ searchPending: true }, () => <GallerySkeleton />)
                .with({ isSearching: true }, () => (
                  <CenteredMessage
                    icon={<SearchX aria-hidden />}
                    title={t('common.search.empty')}
                    hint={t('common.search.hint')}
                  >
                    <Button
                      variant="secondary"
                      onClick={() => galleryData?.setSearchQuery('')}
                    >
                      {t('common.search.clear')}
                    </Button>
                  </CenteredMessage>
                ))
                .otherwise(() => (
                  <CenteredMessage
                    icon={<Images aria-hidden />}
                    title={t('gallery.empty')}
                  >
                    <Button
                      variant="secondary"
                      onClick={galleryData?.onOpenSettings}
                    >
                      {t('gallery.checkFolders')}
                    </Button>
                  </CenteredMessage>
                ))
            : match(widthState)
                .with({ status: 'measuring' }, () => <GallerySkeleton />)
                .with({ status: 'ready' }, ({ width }) => (
                  <DayList
                    width={width}
                    days={days}
                    layout={layout}
                    interaction={interaction}
                    onClearSelection={handleClearSelection}
                    onTopDayChange={handleTopDayChange}
                  />
                ))
                .exhaustive()}
        </div>
        {viewerIndex !== -1 && (
          <PhotoViewer
            items={viewerItems}
            index={viewerIndex}
            onIndexChange={(index) =>
              setViewerPhotoId(viewerItems[index].photo.id)
            }
            onClose={() => setViewerPhotoId(null)}
          />
        )}
      </GalleryErrorBoundary>
    );
  },
);

GalleryContent.displayName = 'GalleryContent';

export default GalleryContent;
