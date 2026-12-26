import { describe, expect, it } from 'vitest';

import type { Photo } from '../../../types/photo';
import type { GalleryDay } from '../dayGroups';
import {
  countPhotosAbove,
  DAY_GAP,
  DAY_HEADING_HEIGHT,
  headingGroups,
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

  it('写真が 1 段だけの日は、見出しを含めても左の一覧より高くしない', () => {
    const { rows, listHeight } = layoutDay(
      dayOf([1, 0, 0, 0, 0, 0, 0, 0, 0], true),
      1280,
    );
    expect(rows).toHaveLength(1);
    expect(rowHeight(rows[0])).toBeLessThanOrEqual(listHeight);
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

  /** 訪問ごとに 1 枚ずつ並んだ段を、写真の幅から作る。最初の写真だけ、前の行からの続きにもできる。 */
  const rowOf = (widths: number[], isContinued = false) => ({
    photos: widths.map((width, visitIndex) => ({
      photo: dayOf([1]).visits[0].photos[0],
      visitIndex,
      isFirstOfVisit: !(isContinued && visitIndex === 0),
      width,
    })),
  });
  const fullWidth = (widths: number[]) =>
    widths.reduce((sum, width) => sum + width + PHOTO_GAP, -PHOTO_GAP);

  /** まとまりごとの、見出しを広げてよい上限。null は貸す側と、広げない見出し */
  it.each([
    ['右が広ければ右へ広げる', [80, 400], [[168, null]]],
    ['右が無ければ左へ広げる', [400, 80], [[null, 168]]],
    ['両側が広ければ右を選ぶ', [400, 80, 400], [[null], [168, null]]],
    [
      '右で足りなければ、広く取れる左を選ぶ',
      [400, 80, 170],
      [[null, 168], [null]],
    ],
    ['両隣に貸すときは半分ずつ', [80, 200, 80], [[96, null, 96]]],
    [
      '細い写真が続くところでは広げない',
      [80, 80, 80, 400],
      [[null], [null], [168, null]],
    ],
  ])('%s', (_, widths, expected) => {
    expect(
      headingGroups(rowOf(widths), fullWidth(widths)).map(({ cells }) =>
        cells.map(({ maxWidth }) => maxWidth),
      ),
    ).toEqual(expected);
  });

  it('行末に空きがあれば、最後の見出しを空きへ広げる', () => {
    const [{ width, cells }] = headingGroups(rowOf([80]), 600);
    expect(width).toBe(600);
    expect(cells.map(({ maxWidth }) => maxWidth)).toEqual([168, null]);
    expect(cells[1].span).toBeNull();
  });

  it('前の行からの続きも、細ければ幅を貸さない', () => {
    const shape = (first: number) =>
      headingGroups(rowOf([first, 80], true), first + 80 + PHOTO_GAP).length;
    expect(shape(100)).toBe(2);
    expect(shape(400)).toBe(1);
  });

  it('まとまりは写真の幅に揃い、広げても貸す側の名前の場所が残る', () => {
    for (const widths of [
      [80, 180, 80],
      [100, 100, 170, 100],
      [80, 400, 80, 80, 300],
    ]) {
      const groups = headingGroups(rowOf(widths), fullWidth(widths));
      expect(
        groups.reduce((sum, { width }) => sum + width + PHOTO_GAP, -PHOTO_GAP),
      ).toBeCloseTo(fullWidth(widths));
      for (const { width, cells } of groups.filter(
        (group) => group.cells.length > 1,
      )) {
        const needed = cells.reduce(
          (sum, { maxWidth }) => sum + (maxWidth ?? 168) + PHOTO_GAP,
          -PHOTO_GAP,
        );
        expect(needed).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('countPhotosAbove', () => {
  const layout = layoutDay(dayOf([200, 300]), 1280);

  it('ワールドの見出しを含めて、上へ流れきった行の写真だけを数える', () => {
    const { rows } = layout;
    const headings = rows.filter(({ headingHeight }) => headingHeight > 0);
    expect(headings.length).toBeGreaterThan(1);

    let rowTop = 0;
    let passed = 0;
    for (const row of rows) {
      expect(countPhotosAbove(layout, rowTop + 1)).toBe(passed);
      expect(countPhotosAbove(layout, rowTop + rowHeight(row) - 1)).toBe(
        passed,
      );
      rowTop += rowHeight(row) + PHOTO_GAP;
      passed += row.photos.length;
    }
  });

  it('日の下端では、その日の写真をすべて数える', () => {
    expect(countPhotosAbove(layout, layout.height)).toBe(500);
  });
});
