import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * 一覧の写真を押したときに開くもの。
 * - `viewer`: このアプリの写真のウィンドウ
 * - `system`: OS で写真に結び付けたアプリ
 */
export type PhotoOpenMode = 'viewer' | 'system';

interface PhotoOpenModeState {
  openMode: PhotoOpenMode;
  setOpenMode: (openMode: PhotoOpenMode) => void;
}

/** 写真の開き方の設定。次の起動でも保つ。 */
export const usePhotoOpenMode = create<PhotoOpenModeState>()(
  persist<PhotoOpenModeState>(
    (set) => ({
      openMode: 'viewer',
      setOpenMode: (openMode) => set({ openMode }),
    }),
    { name: 'photo-open-mode' },
  ),
);
