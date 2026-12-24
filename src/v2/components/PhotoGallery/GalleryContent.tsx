import { useVirtualizer } from '@tanstack/react-virtual';
import { format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { Images, SearchX } from 'lucide-react';
import {
  memo,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
import {
  type SharedVisit,
  ShareVisitProvider,
  VisitShareDialog,
} from '../Visit/VisitShareDialog';
import { DateJumpSidebar } from './DateJumpSidebar';
import { type GalleryDay, groupVisitsByDay } from './dayGroups';
import {
  DAY_HEADING_HEIGHT,
  type DayLayout,
  layoutDay,
  photoOffsetInDay,
} from './dayLayout';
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
  /** 写真の一覧をまだ 1 度も読み終えていない */
  isLoadingPhotos?: boolean;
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

interface DayListHandle {
  /** その写真が見える位置まで動かし、フォーカスを移す。 */
  focusPhoto: (photoId: string) => void;
  /** その訪問の行へフォーカスを移す。画面に無ければ一覧へ移す。 */
  focusVisit: (visitKey: string) => void;
}

interface DayListProps {
  ref: Ref<DayListHandle>;
  /** 変わったら先頭へ戻る（検索の言葉など） */
  resetKey: string;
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

/** 移動した先の写真は次の描画まで無いため、現れるまで数フレーム待つ。 */
const focusTile = (container: HTMLElement, photoId: string, tries = 20) => {
  const tile = container.querySelector<HTMLElement>(
    `[data-photo-id="${CSS.escape(photoId)}"] button`,
  );
  if (tile) {
    tile.focus({ preventScroll: true });
    return;
  }
  if (tries > 0) {
    requestAnimationFrame(() => focusTile(container, photoId, tries - 1));
  }
};

interface ScrollAnchor {
  date: Date;
  /** 日の区画の上端からの距離の割合 */
  ratio: number;
}

/** いまの位置を「どの日の、どのあたりか」で表す。先頭にいるときは null。 */
const anchorAt = (
  days: GalleryDay[],
  layouts: DayLayout[],
  scrollTop: number,
): ScrollAnchor | null => {
  if (scrollTop <= 0) {
    return null;
  }
  let start = 0;
  for (const [index, { height }] of layouts.entries()) {
    if (scrollTop < start + height) {
      return { date: days[index].date, ratio: (scrollTop - start) / height };
    }
    start += height;
  }
  return null;
};

/** 覚えた位置を新しい配置での距離に直す。その日が無くなっていれば、次に古い日の先頭にする。 */
const offsetOfAnchor = (
  days: GalleryDay[],
  layouts: DayLayout[],
  { date, ratio }: ScrollAnchor,
): number => {
  let start = 0;
  for (const [index, { height }] of layouts.entries()) {
    const difference = days[index].date.getTime() - date.getTime();
    if (difference <= 0) {
      return difference === 0 ? start + height * ratio : start;
    }
    start += height;
  }
  return start;
};

/** フォーカスを移すとき、写真の上に残す余白 */
const FOCUS_MARGIN = 72;

/** 日ごとの一覧。画面の近くの日だけを描く。 */
const DayList = memo(
  ({
    ref,
    resetKey,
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
    // 位置を直すときに新しい高さが要るため、測り直しを待たずに自分で合計する。
    const totalHeight = useMemo(
      () => layouts.reduce((sum, { height }) => sum + height, 0),
      [layouts],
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

    // 幅や並べ方が変わると上にある日の高さも変わる。見ていた日が動かないように位置を直す。
    const previousRef = useRef({ days, layouts });
    useLayoutEffect(() => {
      const element = scrollRef.current;
      const previous = previousRef.current;
      previousRef.current = { days, layouts };
      if (!element || previous.layouts === layouts) {
        return;
      }
      // 一覧が短くなったとき、element.scrollTop はもう新しい末尾に切り詰められている。
      const anchor = anchorAt(
        previous.days,
        previous.layouts,
        virtualizer.scrollOffset ?? 0,
      );
      if (anchor) {
        element.scrollTop = offsetOfAnchor(days, layouts, anchor);
        // 次の配置の変更が scroll イベントより先に来ても、いま直した位置を基準にできるようにする。
        virtualizer.scrollOffset = element.scrollTop;
      }
      virtualizer.measure();
    }, [days, layouts, virtualizer]);

    const resetKeyRef = useRef(resetKey);
    useLayoutEffect(() => {
      if (resetKeyRef.current !== resetKey && scrollRef.current) {
        scrollRef.current.scrollTop = 0;
      }
      resetKeyRef.current = resetKey;
    }, [resetKey]);

    useImperativeHandle(
      ref,
      () => ({
        focusPhoto: (photoId) => {
          const element = scrollRef.current;
          if (!element) {
            return;
          }
          let start = 0;
          for (const dayLayout of layouts) {
            const offset = photoOffsetInDay(dayLayout, photoId);
            if (offset !== null) {
              const top = start + offset;
              const isVisible =
                top >= element.scrollTop &&
                top < element.scrollTop + element.clientHeight - FOCUS_MARGIN;
              if (!isVisible) {
                element.scrollTop = top - FOCUS_MARGIN;
              }
              focusTile(element, photoId);
              return;
            }
            start += dayLayout.height;
          }
          // 写真が消えていても、キーボードの操作を一覧から続けられるようにする。
          element.focus({ preventScroll: true });
        },
        focusVisit: (visitKey) => {
          const element = scrollRef.current;
          const row = element?.querySelector<HTMLElement>(
            `[data-visit-key="${CSS.escape(visitKey)}"]`,
          );
          (row ?? element)?.focus({ preventScroll: true });
        },
      }),
      [layouts],
    );

    const virtualDays = virtualizer.getVirtualItems();
    const lastIndex = virtualDays.at(-1)?.index ?? -1;
    // Chromium は scrollTop を物理ピクセルに丸めるため、境目では 1px 下の日を採る。
    const topItem = virtualizer.getVirtualItemForOffset(
      (virtualizer.scrollOffset ?? 0) + 1,
    );
    const topIndex = topItem?.index;
    // 枚数の上限を、もう通り過ぎた日で使い切らないように、見えている日から数える。
    const prefetchFrom = topIndex ?? 0;
    useEffect(() => {
      const paths = days
        .slice(prefetchFrom, lastIndex + 1 + PREFETCH_DAYS)
        .flatMap(({ visits }) => visits.flatMap(({ photos }) => photos))
        .slice(0, PREFETCH_MAX_PHOTOS)
        .flatMap((photo) =>
          isPhotoLoaded(photo) ? photo.photoPath.value : [],
        );
      if (paths.length > 0) {
        prefetchThumbnails(paths);
      }
    }, [days, prefetchFrom, lastIndex, prefetchThumbnails]);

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
          tabIndex={-1}
          data-testid="gallery-scroll"
          className="scrollbar-none outline-none min-h-0 flex-1 overflow-y-auto"
          data-under-toolbar=""
          style={{ paddingInline: GALLERY_PADDING }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onClearSelection();
            }
          }}
        >
          <div className="relative w-full" style={{ height: totalHeight }}>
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
    isLoadingPhotos = false,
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
    const dayListRef = useRef<DayListHandle>(null);
    const [viewerPhotoId, setViewerPhotoId] = useState<string | null>(null);
    const days = useMemo(
      () => groupVisitsByDay(groupedPhotos),
      [groupedPhotos],
    );
    const [sharedVisit, setSharedVisit] = useState<SharedVisit | null>(null);
    // 更新で届いた新しい記録があれば使い、絞り込みで一覧から消えても開いたままにする。
    const sharing = useMemo(
      () =>
        sharedVisit && {
          ...sharedVisit,
          visit:
            days
              .flatMap(({ visits }) => visits)
              .find(({ key }) => key === sharedVisit.visit.key) ??
            sharedVisit.visit,
        },
      [days, sharedVisit],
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
    // 絞り込みなどで写真が一覧から消えたら閉じたことにし、写真が戻っても勝手に開かない。
    useEffect(() => {
      if (viewerPhotoId !== null && viewerIndex === -1) {
        setViewerPhotoId(null);
      }
    }, [viewerPhotoId, viewerIndex]);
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
    const title =
      topDay && days.length > 0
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
          {/* 訪問の記録だけが先に届いても、写真のない日の配置を一瞬見せない。 */}
          {isLoadingPhotos ? (
            <GallerySkeleton />
          ) : days.length === 0 ? (
            match({ isSearching, searchPending: Boolean(searchPending) })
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
                    onClick={() => galleryData?.onOpenSettings('folders')}
                  >
                    {t('gallery.checkFolders')}
                  </Button>
                </CenteredMessage>
              ))
          ) : (
            match(widthState)
              .with({ status: 'measuring' }, () => <GallerySkeleton />)
              .with({ status: 'ready' }, ({ width }) => (
                <ShareVisitProvider value={setSharedVisit}>
                  <DayList
                    ref={dayListRef}
                    resetKey={galleryData?.searchQuery ?? ''}
                    width={width}
                    days={days}
                    layout={layout}
                    interaction={interaction}
                    onClearSelection={handleClearSelection}
                    onTopDayChange={handleTopDayChange}
                  />
                </ShareVisitProvider>
              ))
              .exhaustive()
          )}
        </div>
        {viewerIndex !== -1 && (
          <PhotoViewer
            items={viewerItems}
            index={viewerIndex}
            onIndexChange={(index) =>
              setViewerPhotoId(viewerItems[index].photo.id)
            }
            onClose={() => setViewerPhotoId(null)}
            onRestoreFocus={() =>
              dayListRef.current?.focusPhoto(viewerItems[viewerIndex].photo.id)
            }
          />
        )}
        {sharing?.visit.worldInfo && (
          <VisitShareDialog
            visit={sharing.visit}
            players={sharing.players}
            worldId={sharing.visit.worldInfo.worldId}
            onClose={() => setSharedVisit(null)}
            onRestoreFocus={() =>
              dayListRef.current?.focusVisit(sharing.visit.key)
            }
          />
        )}
      </GalleryErrorBoundary>
    );
  },
);

GalleryContent.displayName = 'GalleryContent';

export default GalleryContent;
