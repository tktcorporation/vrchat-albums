import type { Photo } from '../../types/photo';
import type { GalleryDay } from './dayGroups';
import { countPhotosAbove, type DayLayout } from './dayLayout';

/** サムネイルを先に読む日数と枚数 */
const PREFETCH_DAYS = 3;
const PREFETCH_MAX_PHOTOS = 120;

/**
 * 見えている行から先にある写真。サムネイルの先読みに使う。
 * 枚数の上限を通り過ぎた写真で使い切らないように、上へ流れた行は数えない。
 */
export const upcomingPhotos = ({
  days,
  layouts,
  topIndex,
  offsetInTopDay,
  lastIndex,
}: {
  days: GalleryDay[];
  layouts: DayLayout[];
  /** 画面の上端にある日 */
  topIndex: number;
  /** その日の上端から画面の上端までの距離 */
  offsetInTopDay: number;
  /** 画面に描いてある最後の日 */
  lastIndex: number;
}): Photo[] => {
  const top = layouts.at(topIndex);
  const passed = top ? countPhotosAbove(top, offsetInTopDay) : 0;
  return days
    .slice(topIndex, lastIndex + 1 + PREFETCH_DAYS)
    .flatMap(({ visits }) => visits.flatMap(({ photos }) => photos))
    .slice(passed, passed + PREFETCH_MAX_PHOTOS);
};
