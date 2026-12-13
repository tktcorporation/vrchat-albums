import { useVirtualizer } from '@tanstack/react-virtual';
import type React from 'react';
import {
  memo,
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

import { LAYOUT_CONSTANTS } from '../../constants/layoutConstants';
import { useContainerWidth } from '../../hooks/useContainerWidth';
import type { UseLoadingStateResult } from '../../hooks/useLoadingState';
import { useThumbnailCache } from '../../hooks/useThumbnailCache';
import { useI18n } from '../../i18n/store';
import { isPhotoLoaded } from '../../types/photo';
import type { ValidWidth } from '../../types/validWidth';
import { estimateGroupHeight } from '../../utils/estimateGroupHeight';
import { JustifiedLayoutCalculator } from '../../utils/justifiedLayoutCalculator';
import { AppHeader } from '../AppHeader';
import { GroupWithSkeleton } from '../GroupWithSkeleton';
import { LocationGroupHeader } from '../LocationGroupHeader';
import type { PhotoGalleryData } from '../PhotoGallery';
import PhotoGrid from '../PhotoGrid';
import { DateJumpSidebar } from './DateJumpSidebar';
import { GalleryErrorBoundary } from './GalleryErrorBoundary';
import type { GroupedPhoto, GroupedPhotos } from './useGroupPhotos';

/**
 * ギャラリーコンテンツコンポーネントのプロパティ定義
 */
interface GalleryContentProps extends Pick<
  UseLoadingStateResult,
  'isLoadingGrouping'
> {
  searchPending?: boolean;
  /** グループ化された写真データ（親から渡される） */
  groupedPhotos: GroupedPhotos;
  /** 選択された写真のID配列 */
  selectedPhotos: string[];
  /** 選択された写真を更新するハンドラ */
  setSelectedPhotos: (
    update: string[] | ((prev: string[]) => string[]),
  ) => void;
  /** 複数選択モードかどうか */
  isMultiSelectMode: boolean;
  /** 複数選択モードを切り替えるハンドラ */
  setIsMultiSelectMode: (value: boolean) => void;
  /** ギャラリーデータ（統合AppHeaderに渡す） */
  galleryData?: PhotoGalleryData;
}

/**
 * スケルトン行の共通コンポーネント
 */
const SkeletonRow = () => (
  <div className="space-y-2 animate-pulse">
    <div className="h-8 bg-muted rounded-lg w-2/3" />
    <div className="grid grid-cols-4 gap-4">
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
      <div className="aspect-square bg-muted rounded-lg" />
    </div>
  </div>
);

/**
 * 幅測定中のスケルトン表示
 */
const MeasuringSkeleton = () => (
  <div className="flex-1 p-4 space-y-8">
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </div>
);

/**
 * グルーピング中のスケルトン表示
 */
const GroupingSkeleton = () => (
  <div className="flex-1 overflow-y-auto p-4 space-y-8">
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </div>
);

/**
 * 仮想スクロールギャラリーのプロパティ
 */
interface VirtualizedGalleryProps {
  beforeFilterChange: React.RefObject<(() => void) | null>;
  width: ValidWidth;
  filteredGroups: [string, GroupedPhoto][];
  groupsArray: GroupedPhoto[];
  selectedPhotos: string[];
  setSelectedPhotos: (
    update: string[] | ((prev: string[]) => string[]),
  ) => void;
  isMultiSelectMode: boolean;
  setIsMultiSelectMode: (value: boolean) => void;
  galleryData?: PhotoGalleryData;
}

/**
 * 仮想スクロールを使用するギャラリー本体
 *
 * width が ValidWidth 型で保証されているため、レイアウト計算は常に成功する。
 */
const VirtualizedGallery = memo(
  ({
    width,
    beforeFilterChange,
    filteredGroups,
    groupsArray,
    selectedPhotos,
    setSelectedPhotos,
    isMultiSelectMode,
    setIsMultiSelectMode,
    galleryData,
  }: VirtualizedGalleryProps) => {
    const [currentGroupIndex, setCurrentGroupIndex] = useState<
      number | undefined
    >();
    const observerRef = useRef<IntersectionObserver | null>(null);

    // スクロールコンテナへの参照（virtualizer用）
    const scrollElementRef = useRef<HTMLDivElement>(null);

    // ValidWidth を number として使用（型は保証済み）
    const widthValue = width as number;
    const widthRef = useRef(widthValue);
    widthRef.current = widthValue;

    // サムネイルキャッシュ（Google Photos風の高速ローディング）
    const { prefetchThumbnails } = useThumbnailCache();

    // レイアウト計算機（再利用のためメモ化）
    const layoutCalculator = useMemo(() => new JustifiedLayoutCalculator(), []);

    // 仮想スクローラーの設定
    // Note: scrollElementRef を使用して実際のスクロール要素を監視
    const virtualizer = useVirtualizer({
      count: filteredGroups.length,
      getItemKey: useCallback(
        (index: number) => filteredGroups[index][0],
        [filteredGroups],
      ),
      getScrollElement: () => scrollElementRef.current,
      estimateSize: useCallback(
        (index) => {
          const [, group] = filteredGroups[index];
          const estimate = estimateGroupHeight(
            group.photos,
            widthRef.current,
            undefined,
            layoutCalculator,
          );
          return estimate.height;
        },
        [filteredGroups, layoutCalculator],
      ),
      overscan: 5,
    });

    // 幅が変更されたら virtualizer に再計算させる
    useEffect(() => {
      virtualizer.measure();
    }, [widthValue, virtualizer]);

    // filteredGroups の内容が変更されたらサイズを再計算
    // （写真がロードされた時など）
    const totalPhotosCount = useMemo(
      () => filteredGroups.reduce((sum, [, g]) => sum + g.photos.length, 0),
      [filteredGroups],
    );
    useEffect(() => {
      virtualizer.measure();
    }, [totalPhotosCount, virtualizer, filteredGroups.length]);

    // 絞り込む直前に、表示中の写真がある訪問とその画面内の位置を記録する。
    const anchor = useRef<{ key: string; offset: number } | null>(null);
    useImperativeHandle(
      beforeFilterChange,
      () => () => {
        const top = scrollElementRef.current?.scrollTop ?? 0;
        const row = virtualizer.getVirtualItemForOffset(top);
        if (!row) return;
        // 先頭が非表示になる訪問なら直後の写真へ。末尾にしか履歴が残らない場合は最後の写真へ。
        let index = row.index;
        while (
          index < filteredGroups.length &&
          !filteredGroups[index][1].photos.length
        )
          index++;
        if (index === filteredGroups.length) {
          index = row.index - 1;
          while (index >= 0 && !filteredGroups[index][1].photos.length) index--;
        }
        anchor.current =
          index < 0
            ? null
            : {
                key: filteredGroups[index][0],
                offset: index === row.index ? top - row.start : 0,
              };
      },
      [filteredGroups, virtualizer],
    );

    useLayoutEffect(() => {
      const previous = anchor.current;
      if (!previous) return;
      anchor.current = null;
      const index = filteredGroups.findIndex(([key]) => key === previous.key);
      if (index < 0) return;
      const position = virtualizer.getOffsetForIndex(index, 'start');
      if (position)
        virtualizer.scrollToOffset(position[0] + Math.max(0, previous.offset));
    }, [filteredGroups, virtualizer]);

    // 日付ジャンプハンドラー
    const handleJumpToDate = useCallback(
      (groupIndex: number) => {
        virtualizer.scrollToIndex(groupIndex, {
          behavior: 'auto',
          align: 'start',
        });

        requestAnimationFrame(() => {
          virtualizer.scrollToIndex(groupIndex, {
            behavior: 'auto',
            align: 'start',
          });
        });
      },
      [virtualizer],
    );

    // 表示中のグループの写真をプリフェッチ
    useEffect(() => {
      const virtualItems = virtualizer.getVirtualItems();
      if (virtualItems.length === 0) {
        return;
      }

      const firstIndex = virtualItems[0].index;
      const lastIndex = virtualItems.at(-1)!.index;
      const prefetchStart = Math.max(0, firstIndex - 2);
      const prefetchEnd = Math.min(filteredGroups.length, lastIndex + 5);

      const pathsToPrefetch: string[] = [];
      for (let i = prefetchStart; i < prefetchEnd; i++) {
        const [, group] = filteredGroups[i];
        for (const photo of group.photos) {
          if (isPhotoLoaded(photo)) {
            pathsToPrefetch.push(photo.photoPath.value);
          }
        }
      }

      if (pathsToPrefetch.length > 0) {
        prefetchThumbnails(pathsToPrefetch);
      }
    }, [virtualizer, filteredGroups, prefetchThumbnails]);

    // IntersectionObserverでビューポート内のグループを検知
    useEffect(() => {
      if (!scrollElementRef.current) {
        return;
      }

      const observer = new IntersectionObserver(
        (entries) => {
          const visibleEntries = entries.filter(
            (entry) => entry.isIntersecting,
          );
          if (visibleEntries.length > 0) {
            const topEntry = visibleEntries.reduce((prev, current) => {
              return prev.boundingClientRect.top <
                current.boundingClientRect.top
                ? prev
                : current;
            });
            const index = (topEntry.target as HTMLElement).dataset.index;
            if (index !== undefined) {
              setCurrentGroupIndex(Number.parseInt(index, 10));
            }
          }
        },
        {
          root: scrollElementRef.current,
          rootMargin: '-10% 0px -80% 0px',
          threshold: 0,
        },
      );

      observerRef.current = observer;

      return () => {
        observer.disconnect();
      };
    }, []);

    const handleBackgroundClick = useCallback(
      (event: React.MouseEvent<HTMLDivElement>) => {
        if (event.target === scrollElementRef.current && isMultiSelectMode) {
          setSelectedPhotos([]);
          setIsMultiSelectMode(false);
        }
      },
      [isMultiSelectMode, setSelectedPhotos, setIsMultiSelectMode],
    );

    return (
      <>
        <div
          ref={scrollElementRef}
          role="presentation"
          className="flex-1 min-h-0 overflow-y-auto p-4 pr-4 scrollbar-none"
          onClick={handleBackgroundClick}
        >
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const [key, group] = filteredGroups[virtualRow.index];
              const isGroupFullyLoaded =
                group.photos.length > 0 &&
                group.photos.every((photo) => isPhotoLoaded(photo));

              return (
                <div
                  key={key}
                  data-index={virtualRow.index}
                  ref={(el) => {
                    if (el) {
                      observerRef.current?.observe(el);
                    }
                  }}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  {isGroupFullyLoaded ? (
                    <div className="w-full">
                      <LocationGroupHeader
                        worldId={group.worldInfo?.worldId ?? null}
                        worldName={group.worldInfo?.worldName ?? null}
                        worldInstanceId={
                          group.worldInfo?.worldInstanceId ?? null
                        }
                        photoCount={group.photos.length}
                        joinDateTime={group.joinDateTime}
                      />
                      <div className="w-full">
                        <PhotoGrid
                          photos={group.photos}
                          effectiveWidth={widthValue}
                          selectedPhotos={selectedPhotos}
                          setSelectedPhotos={setSelectedPhotos}
                          isMultiSelectMode={isMultiSelectMode}
                          setIsMultiSelectMode={setIsMultiSelectMode}
                          onCopySelected={galleryData?.onCopySelected}
                        />
                      </div>
                    </div>
                  ) : (
                    <GroupWithSkeleton
                      photos={group.photos}
                      effectiveWidth={widthValue}
                      worldId={group.worldInfo?.worldId ?? null}
                      worldName={group.worldInfo?.worldName ?? null}
                      worldInstanceId={group.worldInfo?.worldInstanceId ?? null}
                      photoCount={group.photos.length}
                      joinDateTime={group.joinDateTime}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <DateJumpSidebar
          groups={groupsArray}
          onJumpToDate={handleJumpToDate}
          currentGroupIndex={currentGroupIndex}
          scrollContainer={scrollElementRef.current}
        />
      </>
    );
  },
);

VirtualizedGallery.displayName = 'VirtualizedGallery';

/**
 * 写真グリッドを表示するメインコンテンツエリア
 *
 * ## アーキテクチャ設計：動的レイアウトとバーチャルスクロールの協調
 *
 * このコンポーネントは以下のパターンで動作します：
 *
 * 1. **useContainerWidth フック**
 *    - コンテナ幅を測定し、ValidWidth 型で保証
 *    - 測定中（measuring）と準備完了（ready）の状態を区別
 *
 * 2. **条件付きレンダリング**
 *    - 測定中: MeasuringSkeleton を表示
 *    - 準備完了: VirtualizedGallery を表示（width は常に > 0 が保証）
 *
 * ## 型安全性
 *
 * ValidWidth 型により、レイアウト計算コードでの width === 0 のチェックが不要。
 * 型レベルで 0 以下の値が排除される。
 *
 * @see useContainerWidth - 幅測定フック
 * @see ValidWidth - 有効な幅の Branded Type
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
    const { t } = useI18n();
    // Callback Ref パターンで幅を測定
    const { containerRef: widthCallbackRef, widthState } = useContainerWidth(
      LAYOUT_CONSTANTS.GALLERY_CONTAINER_PADDING,
    );

    const beforeFilterChange = useRef<(() => void) | null>(null);
    const [photosOnly, setPhotosOnly] = useState(false);
    const filteredGroups = useMemo(() => {
      const visits = Object.entries(groupedPhotos);
      return photosOnly
        ? visits.filter(([, visit]) => visit.photos.length > 0)
        : visits;
    }, [groupedPhotos, photosOnly]);

    // DateJumpSidebar用のグループ配列
    const groupsArray = useMemo<GroupedPhoto[]>(() => {
      return filteredGroups.map(([_, group]) => group);
    }, [filteredGroups]);

    // グルーピング中はスケルトンを表示
    if (isLoadingGrouping) {
      return <GroupingSkeleton />;
    }

    return (
      <GalleryErrorBoundary>
        {galleryData && (
          <AppHeader
            searchQuery={galleryData.searchQuery}
            setSearchQuery={galleryData.setSearchQuery}
            onOpenSettings={galleryData.onOpenSettings}
            selectedPhotoCount={galleryData.selectedPhotoCount}
            onClearSelection={galleryData.onClearSelection}
            isMultiSelectMode={galleryData.isMultiSelectMode}
            onCopySelected={galleryData.onCopySelected}
            loadingState={galleryData.loadingState}
            photosOnly={photosOnly}
            onPhotosOnlyChange={(active) => {
              beforeFilterChange.current?.();
              setPhotosOnly(active);
            }}
            showGalleryControls
          />
        )}
        {/* コンテナは常にレンダリング（幅測定のため） */}
        <div ref={widthCallbackRef} className="flex-1 min-h-0 flex flex-col">
          {photosOnly &&
          !searchPending &&
          filteredGroups.length === 0 &&
          Object.keys(groupedPhotos).length > 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4">
              <h2 role="status">{t('common.noPhotosFound')}</h2>
              <Button onClick={() => setPhotosOnly(false)}>
                {t('common.showAllVisits')}
              </Button>
            </div>
          ) : galleryData?.searchQuery && filteredGroups.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <div role="status">
                {searchPending ? (
                  t('common.search.loading')
                ) : (
                  <>
                    <h2 className="text-lg font-semibold text-foreground">
                      {t('common.search.empty')}
                    </h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {t('common.search.hint')}
                    </p>
                  </>
                )}
              </div>
              {!searchPending && (
                <Button
                  className="mt-3"
                  onClick={() => galleryData.setSearchQuery('')}
                >
                  {t('common.search.clear')}
                </Button>
              )}
            </div>
          ) : (
            match(widthState)
              .with({ status: 'measuring' }, () => <MeasuringSkeleton />)
              .with({ status: 'ready' }, ({ width }) => (
                <VirtualizedGallery
                  beforeFilterChange={beforeFilterChange}
                  width={width}
                  filteredGroups={filteredGroups}
                  groupsArray={groupsArray}
                  selectedPhotos={selectedPhotos}
                  setSelectedPhotos={setSelectedPhotos}
                  isMultiSelectMode={isMultiSelectMode}
                  setIsMultiSelectMode={setIsMultiSelectMode}
                  galleryData={galleryData}
                />
              ))
              .exhaustive()
          )}
        </div>
      </GalleryErrorBoundary>
    );
  },
);

GalleryContent.displayName = 'GalleryContent';

export default GalleryContent;
