import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * 一覧の並べ方。
 * - `split`: 左にその日の訪問、右に写真
 * - `band`: 訪問をワールドの絵の帯で見せ、写真をその下に置く
 */
export type GalleryLayout = 'split' | 'band';

interface GalleryLayoutState {
  layout: GalleryLayout;
  setLayout: (layout: GalleryLayout) => void;
}

/** 一覧の並べ方の設定。選んだ瞬間に一覧へ反映し、次の起動でも保つ。 */
export const useGalleryLayout = create<GalleryLayoutState>()(
  persist<GalleryLayoutState>(
    (set) => ({
      layout: 'split',
      setLayout: (layout) => set({ layout }),
    }),
    { name: 'photo-gallery-layout' },
  ),
);
