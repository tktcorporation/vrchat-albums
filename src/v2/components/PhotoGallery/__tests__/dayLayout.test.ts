import { describe, expect, it } from 'vitest';

import type { Photo } from '../../../types/photo';
import type { GalleryDay } from '../dayGroups';
import {
  DAY_GAP,
  DAY_HEADING_HEIGHT,
  headingColumns,
  layoutDay,
  PHOTO_GAP,
  rowHeight,
  VISIT_ROW_HEIGHT,
  visitSpans,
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
  describe.each([1280, 800, 640, 480])('幅 %d', (width) => {
    it.each([
      ['多数', [12, 0, 7, 3]],
      ['1 枚', [0, 1, 0, 0]],
      ['1 か所で 1 枚', [1]],
      ['0 枚', [0, 0, 0, 0]],
      ['1 か所で 0 枚', [0]],
      ['15 か所で 0 枚', Array.from({ length: 15 }, () => 0)],
    ])('%s の日も右側が端まで埋まる', (_, counts) => {
      const { rows, listWidth } = layoutDay(dayOf(counts), width);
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
      const { rows, listHeight } = layoutDay(day, 1232);
      const bottom =
        rows.reduce((sum, row) => sum + rowHeight(row) + PHOTO_GAP, 0) -
        PHOTO_GAP;
      expect(listHeight - bottom).toBeLessThan(70);
    },
  );

  it('写真が 1 枚の日は、続きを同じ大きさの写真に見せない', () => {
    const [row] = layoutDay(dayOf([1]), 1280).rows;
    expect(row.photos).toHaveLength(1);
    expect(row.filler?.kind).toBe('fade');
  });

  it('写真のない日は、訪れたワールドの絵をすべて 1 度ずつ見せる', () => {
    const { rows } = layoutDay(
      dayOf(Array.from({ length: 15 }, () => 0)),
      1280,
    );
    const shown = rows.flatMap(({ filler }) =>
      filler?.kind === 'worlds' ? filler.visitIndexes : [],
    );
    expect(shown).toEqual(Array.from({ length: 15 }, (_, index) => index));
  });

  it('日の高さは、左の一覧と右の写真の高いほうに合わせる', () => {
    const { height, rows } = layoutDay(dayOf([1, 0, 0, 0, 0, 0, 0, 0]), 1280);
    const right =
      rows.reduce((sum, row) => sum + rowHeight(row), 0) +
      PHOTO_GAP * (rows.length - 1);
    const left = DAY_HEADING_HEIGHT + 8 * VISIT_ROW_HEIGHT;
    expect(height).toBeCloseTo(Math.max(left, right) + DAY_GAP);
  });

  it('すべての写真を順番どおりに 1 度ずつ置く', () => {
    const day = dayOf([5, 0, 40, 9], true);
    const placed = layoutDay(day, 1100).rows.flatMap(({ photos }) =>
      photos.map(({ photo }) => photo.id),
    );
    expect(placed).toEqual(
      day.visits.flatMap(({ photos }) => photos.map(({ id }) => id)),
    );
  });

  it('狭い幅でも、写真の場所を左の一覧より広く残す', () => {
    for (const width of [480, 619, 620, 752]) {
      const { listWidth } = layoutDay(dayOf([3]), width);
      expect(width - listWidth).toBeGreaterThan(listWidth);
    }
  });

  it('ワールドが変わる行にだけ、見出しの場所を空ける', () => {
    const { rows } = layoutDay(dayOf([30, 1]), 1280);
    const starts = rows.map(({ photos }) =>
      photos.some(({ isFirstOfVisit }) => isFirstOfVisit),
    );
    expect(starts).toContain(false);
    expect(rows.map(({ headingHeight }) => headingHeight > 0)).toEqual(starts);
  });
});

describe('ワールドの見出し', () => {
  it('続く写真を訪問ごとにまとめ、前の行からの続きを見分ける', () => {
    const { rows } = layoutDay(dayOf([5, 2, 3]), 1280);
    for (const row of rows) {
      const spans = visitSpans(row);
      expect(new Set(spans.map(({ visitIndex }) => visitIndex)).size).toBe(
        spans.length,
      );
      const total =
        spans.reduce((sum, { width }) => sum + width, 0) +
        PHOTO_GAP * (spans.length - 1);
      expect(total).toBeCloseTo(rowWidth({ ...row, filler: null }));
    }
    const starts = rows.flatMap((row) =>
      visitSpans(row).filter(({ isStart }) => isStart),
    );
    expect(starts.map(({ visitIndex }) => visitIndex)).toEqual([0, 1, 2]);
  });

  it('細い写真の見出しは名前の長さまで広げ、続きの線は縮めてよい', () => {
    const { template } = headingColumns(
      [
        { visitIndex: 0, width: 300, isStart: false },
        { visitIndex: 1, width: 80, isStart: true },
        { visitIndex: 2, width: 400, isStart: true },
      ],
      786,
    );
    expect(template).toBe(
      'minmax(0, 300px) minmax(min-content, 80px) minmax(168px, 400px)',
    );
  });

  it('細い写真ばかりの行でも、見出しは行からはみ出さない', () => {
    const spans = Array.from({ length: 9 }, (_, visitIndex) => ({
      visitIndex,
      width: 99,
      isStart: true,
    }));
    const width = 99 * 9 + PHOTO_GAP * 8;
    const { maxLabelWidth } = headingColumns(spans, width);
    expect(maxLabelWidth * 9 + PHOTO_GAP * 8).toBeLessThanOrEqual(width);
  });
});
