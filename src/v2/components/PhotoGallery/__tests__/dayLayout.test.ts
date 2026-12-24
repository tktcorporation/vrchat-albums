import { describe, expect, it } from 'vitest';

import type { Photo } from '../../../types/photo';
import type { GalleryDay } from '../dayGroups';
import {
  countPhotosAbove,
  DAY_GAP,
  DAY_HEADING_HEIGHT,
  layoutDay,
  PHOTO_GAP,
  VISIT_ROW_HEIGHT,
} from '../dayLayout';

/** 訪問ごとの写真の枚数から 1 日を作る。 */
const dayOf = (photoCounts: number[], portrait = false): GalleryDay => ({
  key: '2026-12-20',
  date: new Date(2026, 11, 20),
  photoCount: photoCounts.reduce((sum, count) => sum + count, 0),
  visits: photoCounts.map((count, visit) => ({
    key: String(visit),
    joinDateTime: new Date(2026, 11, 20, 20, visit),
    worldInfo: {
      worldId: `wrld_${visit}`,
      worldName: `World ${visit}`,
      worldInstanceId: '1',
    },
    photos: Array.from(
      { length: count },
      (_, index) =>
        ({
          id: `${visit}-${index}`,
          width: portrait ? 1080 : 1920,
          height: portrait ? 1920 : 1080,
        }) as Photo,
    ),
  })),
});

const rowWidth = ({
  photos,
  filler,
}: ReturnType<typeof layoutDay>['rows'][number]) =>
  photos.reduce((sum, { width }) => sum + width, 0) +
  PHOTO_GAP * Math.max(0, photos.length - 1) +
  (filler?.width ?? 0);

describe('layoutDay', () => {
  describe.each([1280, 800, 640])('幅 %d', (width) => {
    it.each([
      ['多数', [12, 0, 7, 3]],
      ['1 枚', [0, 1, 0, 0]],
      ['1 か所で 1 枚', [1]],
      ['0 枚', [0, 0, 0, 0]],
      ['1 か所で 0 枚', [0]],
      ['15 か所で 0 枚', Array.from({ length: 15 }, () => 0)],
    ])('左右に分けたとき、%s の日も右側が端まで埋まる', (_, counts) => {
      const { rows, listWidth } = layoutDay(dayOf(counts), width, 'split');
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        // 縁に残る 1〜2 枚分に満たない隙間（最大 42px）だけを許す。
        expect(rowWidth(row)).toBeGreaterThan(width - listWidth - 43);
        expect(rowWidth(row)).toBeLessThanOrEqual(width - listWidth + 0.5);
      }
    });
  });

  it.each([
    ['同じワールドに 15 回、写真なし', 1, 15, 0],
    ['2 つのワールドに 20 回、写真なし', 2, 20, 0],
    ['6 つのワールドに 20 回、写真 1 枚', 6, 20, 1],
    ['1 つのワールドに 12 回、写真 2 枚', 1, 12, 2],
  ])(
    '訪問が多く左の一覧が長い日（%s）も、右の下に穴を空けない',
    (_, worldCount, visitCount, photoCount) => {
      const day = dayOf(
        Array.from({ length: visitCount }, (_visit, index) =>
          index === 0 ? photoCount : 0,
        ),
      );
      day.visits = day.visits.map((visit, index) => ({
        ...visit,
        worldInfo: {
          worldId: `wrld_${index % worldCount}`,
          worldName: 'World',
          worldInstanceId: '1',
        },
      }));
      const { rows, listHeight } = layoutDay(day, 1232, 'split');
      const bottom =
        rows.reduce((sum, { height }) => sum + height + PHOTO_GAP, 0) -
        PHOTO_GAP;
      expect(listHeight - bottom).toBeLessThan(70);
    },
  );

  it('写真が 1 枚の日は、続きを同じ大きさの写真に見せない', () => {
    const [split] = layoutDay(dayOf([1]), 1280, 'split').rows;
    expect(split.photos).toHaveLength(1);
    expect(split.filler?.kind).toBe('fade');

    const [band] = layoutDay(dayOf([0, 1, 0]), 1280, 'band').rows;
    expect(band.filler?.kind).toBe('fade');
  });

  it('写真のない日は、訪れたワールドの絵をすべて 1 度ずつ見せる', () => {
    const { rows } = layoutDay(
      dayOf(Array.from({ length: 15 }, () => 0)),
      1280,
      'split',
    );
    const shown = rows.flatMap(({ filler }) =>
      filler?.kind === 'worlds' ? filler.visitIndexes : [],
    );
    expect(shown).toEqual(Array.from({ length: 15 }, (_, index) => index));
  });

  it('日の高さは、左の一覧と右の写真の高いほうに合わせる', () => {
    const { height, rows } = layoutDay(
      dayOf([1, 0, 0, 0, 0, 0, 0, 0]),
      1280,
      'split',
    );
    const right =
      rows.reduce((sum, row) => sum + row.height, 0) +
      PHOTO_GAP * (rows.length - 1);
    const left = DAY_HEADING_HEIGHT + 8 * VISIT_ROW_HEIGHT;
    expect(height).toBeCloseTo(Math.max(left, right) + DAY_GAP);
  });

  it('すべての写真を順番どおりに 1 度ずつ置く', () => {
    const day = dayOf([5, 0, 40, 9], true);
    for (const layout of ['split', 'band'] as const) {
      const placed = layoutDay(day, 1100, layout).rows.flatMap(({ photos }) =>
        photos.map(({ photo }) => photo.id),
      );
      expect(placed).toEqual(
        day.visits.flatMap(({ photos }) => photos.map(({ id }) => id)),
      );
    }
  });

  it('帯は訪問が多いと段を分け、どの段にも偏りなく並べる', () => {
    const { bandRows } = layoutDay(
      dayOf(Array.from({ length: 15 }, () => 0)),
      1280,
      'band',
    );
    expect(bandRows.map((row) => row.length)).toEqual([5, 5, 5]);
  });

  it('狭い窓では、左右に分ける設定でも帯で見せる', () => {
    expect(layoutDay(dayOf([3]), 600, 'split').mode).toBe('band');
    expect(layoutDay(dayOf([3]), 640, 'split').mode).toBe('split');
  });
});

describe('countPhotosAbove', () => {
  const day = dayOf([200, 300]);

  it.each(['split', 'band'] as const)(
    '%s では、上へ流れきった行の写真だけを数える',
    (mode) => {
      const layout = layoutDay(day, 1280, mode);
      const [first, second, third] = layout.rows;
      // 写真の 1 行目が始まる位置。最後の行の下端は日の高さから余白を引いた位置になる。
      const rowsTop =
        layout.height -
        DAY_GAP -
        layout.rows.reduce((sum, { height }) => sum + height, 0) -
        PHOTO_GAP * (layout.rows.length - 1);
      const thirdTop = rowsTop + first.height + second.height + PHOTO_GAP * 2;

      expect(countPhotosAbove(layout, 0)).toBe(0);
      expect(countPhotosAbove(layout, rowsTop + first.height - 1)).toBe(0);
      expect(countPhotosAbove(layout, thirdTop + 1)).toBe(
        first.photos.length + second.photos.length,
      );
      expect(countPhotosAbove(layout, thirdTop + third.height - 1)).toBe(
        first.photos.length + second.photos.length,
      );
    },
  );

  it('日の下端では、その日の写真をすべて数える', () => {
    const layout = layoutDay(day, 1280, 'split');
    expect(countPhotosAbove(layout, layout.height)).toBe(500);
  });
});
