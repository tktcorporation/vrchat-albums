import { describe, expect, it } from 'vitest';

import type { Photo } from '../../../types/photo';
import type { GalleryDay } from '../dayGroups';
import { layoutDay, PHOTO_GAP } from '../dayLayout';
import { upcomingPhotos } from '../upcomingPhotos';

const dayOf = (name: string, count: number): GalleryDay => ({
  key: name,
  date: new Date(2026, 11, 20),
  photoCount: count,
  visits: [
    {
      key: name,
      joinDateTime: new Date(2026, 11, 20, 20),
      worldInfo: null,
      photos: Array.from(
        { length: count },
        (_, index) =>
          ({ id: `${name}-${index}`, width: 1920, height: 1080 }) as Photo,
      ),
    },
  ],
});

const upcomingIds = (
  days: GalleryDay[],
  position: { topIndex: number; offsetInTopDay: number; lastIndex: number },
) =>
  upcomingPhotos({
    days,
    layouts: days.map((day) => layoutDay(day, 1280, 'split')),
    ...position,
  }).map(({ id }) => id);

describe('upcomingPhotos', () => {
  it('写真の多い日の途中では、見えている行から 120 枚を選ぶ', () => {
    const day = dayOf('a', 500);
    const { rows } = layoutDay(day, 1280, 'split');
    const passedRows = rows.slice(0, 50);
    const ids = upcomingIds([day], {
      topIndex: 0,
      offsetInTopDay: passedRows.reduce(
        (sum, { height }) => sum + height + PHOTO_GAP,
        0,
      ),
      lastIndex: 0,
    });
    expect(ids).toHaveLength(120);
    expect(ids[0]).toBe(rows[50].photos[0].photo.id);
  });

  it('描いてある日の 3 日先まで選び、通り過ぎた日は選ばない', () => {
    const days = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => dayOf(name, 1));
    expect(
      upcomingIds(days, { topIndex: 1, offsetInTopDay: 0, lastIndex: 1 }),
    ).toStrictEqual(['b-0', 'c-0', 'd-0', 'e-0']);
  });

  it('写真が無ければ何も選ばない', () => {
    expect(
      upcomingIds([], { topIndex: 0, offsetInTopDay: 0, lastIndex: -1 }),
    ).toStrictEqual([]);
  });
});
