import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface ViewerPanelsState {
  /** 下の写真の列 */
  filmstrip: boolean;
  /** 右の情報 */
  info: boolean;
  toggleFilmstrip: () => void;
  toggleInfo: () => void;
}

/** 写真のウィンドウで開いている部分。次に開いたときも同じ形にする。 */
export const useViewerPanels = create<ViewerPanelsState>()(
  persist<ViewerPanelsState>(
    (set) => ({
      filmstrip: true,
      info: false,
      toggleFilmstrip: () =>
        set(({ filmstrip }) => ({ filmstrip: !filmstrip })),
      toggleInfo: () => set(({ info }) => ({ info: !info })),
    }),
    { name: 'photo-viewer-panels' },
  ),
);
