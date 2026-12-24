import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Photo } from '../../../types/photo';
import { usePhotoGallery } from '../usePhotoGallery';

const { setData } = vi.hoisted(() => ({ setData: vi.fn() }));

// モックデータ
const mockPhotos = [
  {
    id: '1',
    photoPath: '/path/to/VRChat_2024-01-01_01-00-00.000_1920x1080.png',
    photoTakenAt: new Date('2024-01-01T01:00:00Z'),
    width: 1920,
    height: 1080,
  },
  {
    id: '2',
    photoPath: '/path/to/VRChat_2024-01-01_00-00-00.000_1920x1080.png',
    photoTakenAt: new Date('2024-01-01T00:00:00Z'),
    width: 1920,
    height: 1080,
  },
  {
    id: '3',
    photoPath: '/path/to/VRChat_2023-12-31_23-00-00.000_1920x1080.png',
    photoTakenAt: new Date('2023-12-31T23:00:00Z'),
    width: 1920,
    height: 1080,
  },
  {
    id: '4',
    photoPath: '/path/to/VRChat_2023-12-31_22-00-00.000_1920x1080.png',
    photoTakenAt: new Date('2023-12-31T22:00:00Z'),
    width: 1920,
    height: 1080,
  },
];

type MockPhotoType = (typeof mockPhotos)[number];

// モックの設定
/**
 * テスト用の状態管理オブジェクトを生成するヘルパー関数。
 * setState と getState を通じて疑似的なクエリ結果を制御する。
 */
const createMockState = () => {
  let isLoading = true;
  let photoData: MockPhotoType[] | undefined;

  /**
   * モックの読み込み状態とデータを更新する補助関数。
   * 各テストケースから状態変更をシミュレートするために利用する。
   */
  const setState = (loading: boolean, data: typeof photoData) => {
    isLoading = loading;
    photoData = data;
  };

  /**
   * useQuery の戻り値を模したオブジェクトを返す関数。
   * renderHook 内で現在のモック状態を参照するのに使用する。
   */
  const getState = () => ({
    data: photoData,
    isLoading,
  });

  return { setState, getState };
};

const mockState = createMockState();

const mockPlayers = [
  {
    id: 'p1',
    playerId: 'p1',
    playerName: 'Test Player',
    joinDateTime: new Date('2024-01-01T01:00:00Z'),
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

// useGroupPhotosのモック
vi.mock('../useGroupPhotos', () => ({
  useGroupPhotos: (photos: Photo[]) => {
    const groups: Record<
      string,
      {
        photos: Photo[];
        worldInfo: { worldName: string };
        joinDateTime: Date;
      }
    > = {};

    // 最新の写真でグループを作成
    if (photos.length > 0) {
      const latestPhoto = photos[0];
      const key = latestPhoto.takenAt.toISOString().split('T')[0];
      groups[key] = {
        photos: photos.map((p) => ({
          ...p,
          location: {
            joinedAt: p.takenAt,
          },
        })),
        worldInfo: {
          worldName: 'Test World',
        },
        joinDateTime: latestPhoto.takenAt,
      };
    }

    return {
      groupedPhotos: groups,
      isLoading: false,
      debug: {
        totalPhotos: photos.length,
        totalGroups: Object.keys(groups).length,
      },
    };
  },
}));

vi.mock('./../../../../trpc', () => ({
  trpcReact: {
    useUtils: () => ({
      vrchatPhoto: { getVrchatPhotoPathModelList: { setData } },
    }),
    vrchatPhoto: {
      getVrchatPhotoPathModelList: {
        useQuery: () => mockState.getState(),
      },
      getVRChatPhotoItemData: {
        useQuery: () => ({
          data: undefined,
          isLoading: false,
        }),
      },
    },
    vrchatWorldJoinLog: {
      getVRChatWorldJoinLogList: {
        useQuery: () => ({
          data: [],
          isLoading: false,
        }),
      },
    },
    logInfo: {
      getSessionInfoBatch: {
        useQuery: (joinDates: Date[]) => {
          // 検索クエリが存在する場合のみプレイヤーデータを返す
          const data: Record<
            string,
            {
              worldId: string | null;
              worldName: string | null;
              worldInstanceId: string | null;
              players: typeof mockPlayers;
            }
          > = {};
          for (const date of joinDates) {
            data[date.toISOString()] = {
              worldId: null,
              worldName: null,
              worldInstanceId: null,
              players: mockPlayers,
            };
          }
          return {
            data,
            isLoading: false,
          };
        },
      },
      searchSessionsByPlayerName: {
        useQuery: ({ playerName }: { playerName: string }) => {
          // プレイヤー名検索をモック
          if (playerName.toLowerCase().includes('test player')) {
            // グループの参加日時を返す
            return {
              data: [new Date('2024-01-01T01:00:00Z')],
              isLoading: false,
            };
          }
          return {
            data: [],
            isLoading: false,
          };
        },
      },
    },
  },
}));

describe('usePhotoGallery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockState.setState(true, undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('写真選択と順序保持', () => {
    it('selectedPhotosの初期状態は空配列である', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      expect(result.current.selectedPhotos).toEqual([]);
      expect(Array.isArray(result.current.selectedPhotos)).toBe(true);
    });

    it('写真を選択すると配列に追加される', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      act(() => {
        result.current.setSelectedPhotos(['photo-1']);
      });

      expect(result.current.selectedPhotos).toEqual(['photo-1']);
    });

    it('複数の写真を選択すると選択順序が保持される', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      // 順番に写真を選択
      act(() => {
        result.current.setSelectedPhotos(['photo-3']);
      });
      act(() => {
        result.current.setSelectedPhotos((prev) => [...prev, 'photo-1']);
      });
      act(() => {
        result.current.setSelectedPhotos((prev) => [...prev, 'photo-2']);
      });

      // 選択順序が維持されていることを確認
      expect(result.current.selectedPhotos).toEqual([
        'photo-3',
        'photo-1',
        'photo-2',
      ]);
    });

    it('選択済みの写真を削除しても他の写真の順序は維持される', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      // 3つの写真を選択
      act(() => {
        result.current.setSelectedPhotos(['photo-1', 'photo-2', 'photo-3']);
      });

      // 真ん中の写真を削除
      act(() => {
        result.current.setSelectedPhotos((prev) =>
          prev.filter((id) => id !== 'photo-2'),
        );
      });

      // 残りの写真の順序が維持されていることを確認
      expect(result.current.selectedPhotos).toEqual(['photo-1', 'photo-3']);
    });

    it('選択をクリアすると空配列になる', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      // 写真を選択
      act(() => {
        result.current.setSelectedPhotos(['photo-1', 'photo-2']);
      });

      // クリア
      act(() => {
        result.current.setSelectedPhotos([]);
      });

      expect(result.current.selectedPhotos).toEqual([]);
    });

    it('関数型更新で順序を維持しながら追加・削除ができる', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      // 追加
      act(() => {
        result.current.setSelectedPhotos((prev) => [...prev, 'photo-1']);
      });
      act(() => {
        result.current.setSelectedPhotos((prev) => [...prev, 'photo-2']);
      });

      expect(result.current.selectedPhotos).toEqual(['photo-1', 'photo-2']);

      // 削除して再追加（順序が変わることを確認）
      act(() => {
        result.current.setSelectedPhotos((prev) =>
          prev.filter((id) => id !== 'photo-1'),
        );
      });
      act(() => {
        result.current.setSelectedPhotos((prev) => [...prev, 'photo-1']);
      });

      // photo-1が末尾に移動していることを確認
      expect(result.current.selectedPhotos).toEqual(['photo-2', 'photo-1']);
    });

    it('選択番号は1から始まるインデックスで取得できる', () => {
      const { result } = renderHook(() => usePhotoGallery(''));

      act(() => {
        result.current.setSelectedPhotos(['photo-a', 'photo-b', 'photo-c']);
      });

      const selectedPhotos = result.current.selectedPhotos;

      // indexOf + 1 で選択番号を取得
      expect(selectedPhotos.indexOf('photo-a') + 1).toBe(1);
      expect(selectedPhotos.indexOf('photo-b') + 1).toBe(2);
      expect(selectedPhotos.indexOf('photo-c') + 1).toBe(3);

      // 未選択の写真は0（indexOf が -1 を返すため）
      expect(selectedPhotos.indexOf('photo-d') + 1).toBe(0);
    });
  });

  it('初期状態で写真を正しく読み込む', () => {
    const { result, rerender } = renderHook(() => usePhotoGallery(''));

    // 初期状態の確認
    expect(result.current.isLoading).toBe(true);
    expect(Object.keys(result.current.groupedPhotos)).toHaveLength(0);

    // データ読み込み完了をシミュレート
    act(() => {
      mockState.setState(false, mockPhotos);
      rerender();
      vi.runAllTimers();
    });

    // 読み込み完了後の状態を確認
    expect(result.current.isLoading).toBe(false);
    expect(Object.keys(result.current.groupedPhotos)).toHaveLength(1);

    const group = Object.values(result.current.groupedPhotos)[0];
    expect(group.photos).toHaveLength(4);
    expect(group.worldInfo?.worldName).toBe('Test World');
  });

  it('検索クエリでグループをフィルタリングする', () => {
    const { result, rerender } = renderHook(
      (props: { searchQuery: string }) => usePhotoGallery(props.searchQuery),
      {
        initialProps: { searchQuery: '' },
      },
    );

    // データ読み込み完了をシミュレート
    act(() => {
      mockState.setState(false, mockPhotos);
      rerender({ searchQuery: '' });
      vi.runAllTimers();
    });

    const initialGroupCount = Object.keys(result.current.groupedPhotos).length;
    expect(initialGroupCount).toBe(1);

    rerender({ searchQuery: 'nonexistent' });
    expect(Object.keys(result.current.groupedPhotos).length).toBe(0);

    rerender({ searchQuery: '' });
    expect(Object.keys(result.current.groupedPhotos).length).toBe(
      initialGroupCount,
    );
  });

  it('プレイヤー名でグループをフィルタリングできる', () => {
    const { result, rerender } = renderHook(
      (props: { searchQuery: string }) => usePhotoGallery(props.searchQuery),
      {
        initialProps: { searchQuery: '' },
      },
    );

    act(() => {
      mockState.setState(false, mockPhotos);
      rerender({ searchQuery: 'Test Player' });
      vi.runAllTimers();
    });

    expect(Object.keys(result.current.groupedPhotos).length).toBe(1);

    rerender({ searchQuery: 'Unknown Player' });
    expect(Object.keys(result.current.groupedPhotos).length).toBe(0);
  });

  it('写真のウィンドウで消した写真を、読み直さずに一覧と選択から外す', () => {
    let notify: (photoIds: string[]) => void = () => {};
    vi.stubGlobal('Main', {
      onPhotosRemoved: (listener: typeof notify) => {
        notify = listener;
        return () => {};
      },
    });
    mockState.setState(false, mockPhotos);
    const { result } = renderHook(() => usePhotoGallery(''));
    act(() => result.current.setSelectedPhotos(['1', '2']));

    act(() => notify(['1']));

    const [query, update] = setData.mock.calls[0];
    expect(query).toEqual({ orderByPhotoTakenAt: 'desc' });
    expect(update(mockPhotos).map(({ id }: { id: string }) => id)).toEqual([
      '2',
      '3',
      '4',
    ]);
    expect(result.current.selectedPhotos).toEqual(['2']);
    vi.unstubAllGlobals();
  });

  it('Windows形式とUNIX形式のパスを正しく処理する', () => {
    const windowsStylePhotos = [
      {
        id: '1',
        photoPath:
          'C:\\Users\\test\\VRChat\\2024\\01\\VRChat_2024-01-01_00-00-00.000_1920x1080.png',
        photoTakenAt: new Date('2024-01-01T00:00:00Z'),
        width: 1920,
        height: 1080,
      },
    ];

    const unixStylePhotos = [
      {
        id: '2',
        photoPath:
          '/home/test/VRChat/2024/01/VRChat_2024-01-01_00-00-00.000_1920x1080.png',
        photoTakenAt: new Date('2024-01-01T00:00:00Z'),
        width: 1920,
        height: 1080,
      },
    ];

    const { result, rerender } = renderHook(() => usePhotoGallery(''));

    // Windowsスタイルのパスをテスト
    act(() => {
      mockState.setState(false, windowsStylePhotos);
      rerender();
      vi.runAllTimers();
    });

    let group = Object.values(result.current.groupedPhotos)[0];
    expect(group.photos[0].fileNameWithExt?.value).toBe(
      'VRChat_2024-01-01_00-00-00.000_1920x1080.png',
    );

    // UNIXスタイルのパスをテスト
    act(() => {
      mockState.setState(false, unixStylePhotos);
      rerender();
      vi.runAllTimers();
    });

    group = Object.values(result.current.groupedPhotos)[0];
    expect(group.photos[0].fileNameWithExt?.value).toBe(
      'VRChat_2024-01-01_00-00-00.000_1920x1080.png',
    );
  });
});
