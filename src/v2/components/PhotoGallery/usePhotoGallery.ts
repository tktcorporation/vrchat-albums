import { atom, useAtom } from 'jotai';
import { useEffect, useMemo } from 'react';

import { trpcReact } from '@/trpc';

import { VRChatPhotoPathSchema } from '../../../valueObjects';
import { isPhotoLoaded, type Photo } from '../../types/photo';
import type { GroupedPhotos } from './useGroupPhotos';
import { useGroupPhotos } from './useGroupPhotos';

/**
 * ギャラリーのデバッグ情報
 */
interface GalleryDebugInfo {
  /** 元の写真リストの総数 */
  totalPhotosFromSource: number;
  /** 検索クエリでフィルタリングされた後の写真の総数 */
  filteredPhotosCount: number;
  /** 現在表示されているグループの数 */
  displayedGroupsCount: number;
  /** useGroupPhotos フックから返された写真の総数 */
  totalPhotosFromHook: number;
  /** useGroupPhotos フックから返されたグループの総数 */
  totalGroupsFromHook: number;
}

const PHOTO_LIST_QUERY = { orderByPhotoTakenAt: 'desc' } as const;

/** 表示中の写真（モーダル表示用） */
const selectedPhotoAtom = atom<Photo | null>(null);
/** 選択されている写真のID配列（選択順序を保持） */
const selectedPhotosAtom = atom<string[]>([]);
/** 複数選択モードかどうか */
const isMultiSelectModeAtom = atom<boolean>(false);

/**
 * usePhotoGallery フックのオプション
 */
interface UsePhotoGalleryOptions {
  /** グルーピング処理が完了したときに呼び出されるコールバック */
  onGroupingEnd?: () => void;
}

/**
 * 写真ギャラリーの状態管理とロジックを提供するカスタムフック
 * @param searchQuery - ヘッダーの検索バーに入力された検索クエリ
 * @param searchType - 検索タイプ（world | player | undefined）
 * @param options - オプション
 * @returns ギャラリー表示に必要な状態とセッター関数
 */
export function usePhotoGallery(
  searchQuery: string,
  searchType?: 'world' | 'player',
  options?: UsePhotoGalleryOptions,
): {
  /** ワールドセッションごとにグループ化され、検索クエリでフィルタリングされた写真データ */
  groupedPhotos: GroupedPhotos;
  /** 写真データやグルーピング処理がロード中かどうか */
  isLoading: boolean;
  /** 写真の一覧をまだ 1 度も読み終えていない */
  isLoadingPhotos: boolean;
  /** 現在モーダルで表示されている写真オブジェクト (単一選択) */
  selectedPhoto: Photo | null;
  /** モーダル表示する写真オブジェクトを設定する関数 */
  setSelectedPhoto: (photo: Photo | null) => void;
  /** 現在選択されている写真のID配列（選択順序を保持） */
  selectedPhotos: string[];
  /** 選択されている写真のID配列を更新する関数 */
  setSelectedPhotos: (
    update: string[] | ((prev: string[]) => string[]),
  ) => void;
  /** 現在複数選択モードかどうか */
  isMultiSelectMode: boolean;
  /** 複数選択モードの有効/無効を設定する関数 */
  setIsMultiSelectMode: (value: boolean) => void;
  /** デバッグ情報 */
  debug: GalleryDebugInfo;
} {
  const [selectedPhoto, setSelectedPhoto] = useAtom(selectedPhotoAtom);
  const [selectedPhotos, setSelectedPhotos] = useAtom(selectedPhotosAtom);
  const [isMultiSelectMode, setIsMultiSelectMode] = useAtom(
    isMultiSelectModeAtom,
  );

  const { data: photoListRaw, isLoading: isLoadingPhotos } =
    trpcReact.vrchatPhoto.getVrchatPhotoPathModelList.useQuery(
      PHOTO_LIST_QUERY,
      {
        staleTime: 1000 * 60 * 5,
        refetchOnWindowFocus: false,
      },
    );

  // ゴミ箱へ移した写真や、消されていた写真を、読み直さずに一覧からも外す。
  const utils = trpcReact.useUtils();
  useEffect(
    () =>
      window.Main?.onPhotosRemoved((removed) => {
        utils.vrchatPhoto.getVrchatPhotoPathModelList.setData(
          PHOTO_LIST_QUERY,
          (list) => list?.filter(({ id }) => !removed.includes(id)),
        );
        setSelectedPhotos((selected) =>
          selected.filter((id) => !removed.includes(id)),
        );
      }),
    [utils, setSelectedPhotos],
  );

  const photoList: Photo[] = useMemo(() => {
    if (!photoListRaw) {
      return [];
    }
    const mappedList = photoListRaw.map((p) => {
      const parseResult = VRChatPhotoPathSchema.safeParse(p.photoPath);
      if (!parseResult.success) {
        console.warn(`Invalid photo path: ${p.photoPath}`, parseResult.error);
        return null;
      }

      const photoPath = parseResult.data;
      return {
        loadingState: 'loaded' as const,
        id: p.id,
        photoPath,
        fileNameWithExt: photoPath.fileName,
        takenAt: p.photoTakenAt,
        width: p.width,
        height: p.height,
        location: {
          joinedAt: p.photoTakenAt,
        },
      };
    });
    return mappedList.filter(Boolean) as Photo[];
  }, [photoListRaw]);

  const {
    groupedPhotos: originalGroupedPhotos,
    isLoading: isLoadingGrouping,
    debug: groupingDebug,
  } = useGroupPhotos(photoList, options?.onGroupingEnd);

  // プレイヤー名での検索を効率的に行う
  const isPlayerSearch = useMemo(() => {
    // 明示的に検索タイプが指定されている場合はそれを使用
    if (searchType === 'player') {
      return true;
    }
    if (searchType === 'world') {
      return false;
    }

    // タイプが指定されていない場合は従来のヒューリスティック
    if (!searchQuery) {
      return false;
    }

    // まずワールド名で部分一致があるかチェック
    const query = searchQuery.toLowerCase();
    const hasWorldMatch = Object.values(originalGroupedPhotos).some((group) =>
      group.worldInfo?.worldName.toLowerCase().includes(query),
    );

    // ワールド名でマッチしない場合、プレイヤー検索の可能性が高い
    return !hasWorldMatch;
  }, [searchQuery, searchType, originalGroupedPhotos]);

  // プレイヤー名で検索して該当するセッションの日時を取得
  const { data: playerSearchSessions, isLoading: isLoadingPlayerSearch } =
    trpcReact.logInfo.searchSessionsByPlayerName.useQuery(
      { playerName: searchQuery },
      {
        enabled: isPlayerSearch && searchQuery.length > 0,
        staleTime: 1000 * 60 * 5,
        gcTime: 1000 * 60 * 30,
      },
    );

  // プレイヤー検索結果を日時のSetに変換（高速な検索のため）
  const playerSearchSessionSet = useMemo(() => {
    if (!playerSearchSessions) {
      return null;
    }
    return new Set(playerSearchSessions.map((date) => date.toISOString()));
  }, [playerSearchSessions]);

  const filteredGroupedPhotos = useMemo(() => {
    if (!searchQuery) {
      return originalGroupedPhotos;
    }

    const query = searchQuery.toLowerCase();
    const filtered: GroupedPhotos = {};

    for (const [key, group] of Object.entries(originalGroupedPhotos)) {
      // 明示的なワールド検索の場合、ワールド名のみでフィルタ
      if (searchType === 'world') {
        if (group.worldInfo?.worldName.toLowerCase().includes(query)) {
          filtered[key] = group;
        }
        continue;
      }

      // 明示的なプレイヤー検索の場合、プレイヤー名のみでフィルタ
      if (searchType === 'player') {
        if (playerSearchSessionSet) {
          const sessionKey = group.joinDateTime.toISOString();
          if (playerSearchSessionSet.has(sessionKey)) {
            filtered[key] = group;
          }
        }
        continue;
      }

      // タイプが指定されていない場合は従来のロジック
      // ワールド名での検索
      if (group.worldInfo?.worldName.toLowerCase().includes(query)) {
        filtered[key] = group;
        continue;
      }

      // プレイヤー名での検索（サーバーサイド検索結果を使用）
      if (isPlayerSearch && playerSearchSessionSet) {
        const sessionKey = group.joinDateTime.toISOString();
        if (playerSearchSessionSet.has(sessionKey)) {
          filtered[key] = group;
          continue;
        }
      }

      // ファイル名での検索（完全ロード済みの写真のみ対象）
      const matchingPhotos = group.photos.filter(
        (photo: Photo) =>
          isPhotoLoaded(photo) &&
          photo.fileNameWithExt.value.toLowerCase().includes(query),
      );
      if (matchingPhotos.length > 0) {
        filtered[key] = group;
      }
    }
    return filtered;
  }, [
    originalGroupedPhotos,
    searchQuery,
    searchType,
    isPlayerSearch,
    playerSearchSessionSet,
  ]);

  const isLoading =
    isLoadingPhotos || isLoadingGrouping || isLoadingPlayerSearch;

  const filteredPhotosCount = useMemo(() => {
    return Object.values(filteredGroupedPhotos).reduce(
      (sum, group) => sum + group.photos.length,
      0,
    );
  }, [filteredGroupedPhotos]);

  const debug = useMemo<GalleryDebugInfo>(
    () => ({
      totalPhotosFromSource: photoList?.length ?? 0,
      filteredPhotosCount,
      displayedGroupsCount: Object.keys(filteredGroupedPhotos).length,
      totalPhotosFromHook: groupingDebug.totalPhotos,
      totalGroupsFromHook: groupingDebug.totalGroups,
    }),
    [
      photoList?.length,
      filteredPhotosCount,
      filteredGroupedPhotos,
      groupingDebug.totalPhotos,
      groupingDebug.totalGroups,
    ],
  );

  // 返り値オブジェクトをメモ化して、参照の安定性を確保
  return useMemo(
    () => ({
      groupedPhotos: filteredGroupedPhotos,
      isLoading,
      isLoadingPhotos,
      selectedPhoto,
      setSelectedPhoto,
      selectedPhotos,
      setSelectedPhotos,
      isMultiSelectMode,
      setIsMultiSelectMode,
      debug,
    }),
    [
      filteredGroupedPhotos,
      isLoading,
      isLoadingPhotos,
      selectedPhoto,
      setSelectedPhoto,
      selectedPhotos,
      setSelectedPhotos,
      isMultiSelectMode,
      setIsMultiSelectMode,
      debug,
    ],
  );
}
