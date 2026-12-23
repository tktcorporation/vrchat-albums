import { memo, useCallback, useEffect, useState } from 'react';

import { trpcReact } from '@/trpc';

import { useToast } from '../hooks/use-toast';
import { useDebounce } from '../hooks/useDebounce';
import type { UseLoadingStateResult } from '../hooks/useLoadingState';
import { useI18n } from '../i18n/store';
import { isPhotoLoaded } from '../types/photo';
import { useMigrationNotice } from './MigrationNotice';
import GalleryContent from './PhotoGallery/GalleryContent';
import { usePhotoGallery } from './PhotoGallery/usePhotoGallery';
import SettingsModal, { type SettingsTab } from './settings/SettingsModal';

type PhotoGalleryProps = UseLoadingStateResult;

export interface PhotoGalleryData {
  searchQuery: string;
  setSearchQuery: (query: string, type?: 'world' | 'player') => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  selectedPhotoCount: number;
  onClearSelection: () => void;
  isMultiSelectMode: boolean;
  onCopySelected: () => void;
  loadingState: Pick<
    UseLoadingStateResult,
    'isRefreshing' | 'startRefreshing' | 'finishRefreshing'
  >;
}

/**
 * 写真ギャラリーのメインコンポーネント
 * ヘッダー、ギャラリーコンテンツ、設定モーダルを表示します。
 * @param props.startUpStages - アプリ起動時の各処理段階の状態
 */
const PhotoGallery = memo((props: PhotoGalleryProps) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchType, setSearchType] = useState<
    'world' | 'player' | undefined
  >();
  const debouncedSearchQuery = useDebounce(searchQuery, 300); // 300ms のデバウンス
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const { t } = useI18n();
  const { toast } = useToast();
  const { MigrationDialog } = useMigrationNotice();

  const {
    selectedPhotos,
    setSelectedPhotos,
    isMultiSelectMode,
    setIsMultiSelectMode,
    isLoading,
    isLoadingPhotos,
    groupedPhotos,
  } = usePhotoGallery(debouncedSearchQuery, searchType, {
    onGroupingEnd: props.finishLoadingGrouping,
  });

  /** 選択をクリアし、複数選択モードを解除するハンドラ */
  const handleClearSelection = useCallback(() => {
    setSelectedPhotos([]);
    setIsMultiSelectMode(false);
  }, [setSelectedPhotos, setIsMultiSelectMode]);

  // 複数画像をクリップボードにコピーするミューテーション
  const { mutate: copyMultipleImagesToClipboard } =
    trpcReact.electronUtil.copyMultipleImagePaths.useMutation({
      onSuccess: (_, variables) => {
        const count = variables.length;

        if (count > 1) {
          toast({
            title: t('gallery.copiedCount').replace('{count}', String(count)),
            variant: 'default',
          });
        } else {
          toast({
            title: t('locationHeader.copied'),
            variant: 'default',
          });
        }
      },
      onError: (error) => {
        console.error('Failed to copy multiple images to clipboard:', error);
        toast({
          title: t('gallery.copyFailed'),
          variant: 'destructive',
        });
      },
    });

  // 選択された写真をクリップボードにコピーするハンドラ
  /** 選択写真のパスを集めて一括コピーする（選択順序を維持） */
  const handleCopySelected = () => {
    if (selectedPhotos.length === 0) {
      return;
    }

    // 全グループの写真をIDでマップ化（完全ロード済みのみ）
    const photoPathMap = new Map<string, string>();
    for (const group of Object.values(groupedPhotos)) {
      for (const photo of group.photos) {
        if (isPhotoLoaded(photo)) {
          photoPathMap.set(photo.id.toString(), photo.photoPath.value);
        }
      }
    }

    // 選択順序を維持してパスを取得
    const selectedPhotoPaths = selectedPhotos
      .map((id) => photoPathMap.get(id))
      .filter((path): path is string => path !== undefined);

    // 写真をクリップボードにコピー
    if (selectedPhotoPaths.length > 0) {
      copyMultipleImagesToClipboard(selectedPhotoPaths);
    }
  };

  // Esc キーでの選択解除
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        !event.defaultPrevented &&
        event.key === 'Escape' &&
        isMultiSelectMode &&
        // 訪問のカードが開いているときの Esc は、カードだけを閉じる。
        !document.querySelector('[data-visit-card-open]')
      ) {
        handleClearSelection();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMultiSelectMode, handleClearSelection]);

  // 検索ハンドラー（クエリとタイプの両方を更新）
  const handleSearch = useCallback(
    (query: string, type?: 'world' | 'player') => {
      setSearchQuery(query);
      setSearchType(type);
    },
    [],
  );

  // PhotoGalleryData をエクスポートして AppHeader に渡せるようにする
  const galleryData: PhotoGalleryData = {
    searchQuery,
    setSearchQuery: handleSearch,
    onOpenSettings: (tab = 'display') => setSettingsTab(tab),
    selectedPhotoCount: selectedPhotos.length,
    onClearSelection: handleClearSelection,
    isMultiSelectMode,
    onCopySelected: handleCopySelected,
    loadingState: {
      isRefreshing: props.isRefreshing,
      startRefreshing: props.startRefreshing,
      finishRefreshing: props.finishRefreshing,
    },
  };

  return (
    <div className="flex flex-col h-full">
      <MigrationDialog />
      <GalleryContent
        searchPending={isLoading || searchQuery !== debouncedSearchQuery}
        isLoadingPhotos={isLoadingPhotos}
        isLoadingGrouping={props.isLoadingGrouping}
        groupedPhotos={groupedPhotos}
        selectedPhotos={selectedPhotos}
        setSelectedPhotos={setSelectedPhotos}
        isMultiSelectMode={isMultiSelectMode}
        setIsMultiSelectMode={setIsMultiSelectMode}
        galleryData={galleryData}
      />
      {settingsTab && (
        <SettingsModal
          initialTab={settingsTab}
          onClose={() => setSettingsTab(null)}
        />
      )}
    </div>
  );
});

PhotoGallery.displayName = 'PhotoGallery';

export default PhotoGallery;
