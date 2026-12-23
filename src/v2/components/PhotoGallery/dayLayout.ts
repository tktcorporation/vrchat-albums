import type { GalleryLayout } from '../../stores/galleryLayout';
import type { Photo } from '../../types/photo';
import type { GalleryDay, Visit } from './dayGroups';

/** 写真どうしの間隔 */
export const PHOTO_GAP = 3;
/** 日と日の間隔 */
export const DAY_GAP = 36;
/** 日付の見出しの高さ */
export const DAY_HEADING_HEIGHT = 48;
/** 左の一覧の 1 行の高さ */
export const VISIT_ROW_HEIGHT = 32;
/** 帯の 1 段の高さ */
export const BAND_ROW_HEIGHT = 92;
/** 帯の 1 段に並べる訪問の上限 */
const BAND_MAX_PER_ROW = 7;
/** 帯の 1 区画の最小の幅。これより狭いと名前が読めない。 */
const BAND_MIN_PANEL_WIDTH = 132;
/** 写真の行の高さの目安 */
const TARGET_ROW_HEIGHT = { split: 176, band: 208 } as const;
/** 1 行に収める写真の上限。計算量を写真の枚数に比例させる。 */
const MAX_PHOTOS_PER_ROW = 26;
/** 余りを埋めるワールドの絵の上限と、1 枚の最小の幅 */
const FILLER_MAX_WORLDS = 5;
const FILLER_MIN_WIDTH = 84;
/** ワールドの絵だけの行の高さ。左の一覧が長い日は、右に穴が空かないように目安より高くする。 */
const WORLD_ROW_HEIGHT = { min: 132, target: 176 } as const;
/** これより低い余りは、日と日の間の余白に見えるため埋めない。 */
const TAIL_MIN_HEIGHT = 64;
/** 左右に分ける並べ方が成り立つ最小の幅。狭い窓では帯の並べ方で見せる。 */
const SPLIT_MIN_WIDTH = 620;

export interface PhotoBox {
  photo: Photo;
  visitIndex: number;
  /** その訪問の最初の写真。どのワールドかを示す印を付ける。 */
  isFirstOfVisit: boolean;
  width: number;
}

/**
 * 写真だけでは端まで届かない行の、残りの見せ方。
 * - `worlds`: 写真を撮らなかったワールドの絵を斜めに切って並べる
 * - `fade`: その写真のワールドの絵をぼかして消えていく形で続ける（写真と見分けられるようにする）
 */
export type Filler =
  | { kind: 'worlds'; width: number; visitIndexes: number[] }
  | { kind: 'fade'; width: number; visitIndex: number };

export interface PhotoRow {
  height: number;
  photos: PhotoBox[];
  filler: Filler | null;
}

export interface DayLayout {
  mode: GalleryLayout;
  /** 日の区画全体の高さ（下の余白を含む） */
  height: number;
  listWidth: number;
  /** 左の一覧の高さ（日付の見出しを含む） */
  listHeight: number;
  bandRows: number[][];
  rows: PhotoRow[];
}

interface PackItem {
  photo: Photo;
  visitIndex: number;
  isFirstOfVisit: boolean;
  aspectRatio: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

/** 順番を保ったまま、個数の差が 1 以内になるように分ける。 */
const splitEvenly = (indexes: number[], count: number): number[][] =>
  Array.from({ length: count }, (_, part) =>
    indexes.slice(
      Math.round((part * indexes.length) / count),
      Math.round(((part + 1) * indexes.length) / count),
    ),
  );
const DEFAULT_ASPECT_RATIO = 16 / 9;

const aspectRatioOf = ({ width, height }: Photo): number =>
  width > 0 && height > 0 ? width / height : DEFAULT_ASPECT_RATIO;

/** 写真を端まで詰めたときの行の高さ */
const justifiedHeight = (items: PackItem[], width: number): number =>
  (width - PHOTO_GAP * (items.length - 1)) /
  items.reduce((sum, item) => sum + item.aspectRatio, 0);

/**
 * どの行も端まで埋まり、行の高さが目安に近い分け方を選ぶ。
 * 前の行の区切りが後ろの行へ影響するため、全体の外れ具合の合計が最小になる区切りを動的計画法で求める。
 */
export const packRows = (
  items: PackItem[],
  width: number,
  target: number,
): PackItem[][] => {
  const cost = [0];
  const breakAt = [0];
  for (let end = 1; end <= items.length; end++) {
    cost[end] = Number.POSITIVE_INFINITY;
    breakAt[end] = end - 1;
    let ratioSum = 0;
    const first = Math.max(0, end - MAX_PHOTOS_PER_ROW);
    for (let start = end - 1; start >= first; start--) {
      ratioSum += items[start].aspectRatio;
      const height = (width - PHOTO_GAP * (end - start - 1)) / ratioSum;
      if (height < target * 0.5 && start < end - 1) {
        break;
      }
      const deviation = Math.log(Math.max(height, 1) / target);
      // 目安より高い行は写真が少なく間延びして見えるため、低い行より重く数える。
      const penalty = deviation * deviation * (height > target ? 1.6 : 1);
      const total = cost[start] + penalty + 0.004;
      if (total < cost[end]) {
        cost[end] = total;
        breakAt[end] = start;
      }
    }
  }
  const rows: PackItem[][] = [];
  for (let end = items.length; end > 0; end = breakAt[end]) {
    rows.unshift(items.slice(breakAt[end], end));
  }
  return rows;
};

const rowsHeight = (rows: { height: number }[]): number =>
  rows.reduce((sum, row) => sum + row.height, 0) +
  PHOTO_GAP * Math.max(0, rows.length - 1);

/** 同じワールドを 1 枚にまとめた、写真を撮らなかった訪問の添字 */
const unphotographedWorlds = (visits: Visit[]): number[] => {
  const photographed = new Set(
    visits.flatMap(({ photos, worldInfo }) =>
      photos.length > 0 && worldInfo ? [worldInfo.worldId] : [],
    ),
  );
  const seen = new Set<string>();
  return visits.flatMap(({ worldInfo }, index) => {
    if (
      !worldInfo ||
      photographed.has(worldInfo.worldId) ||
      seen.has(worldInfo.worldId)
    ) {
      return [];
    }
    seen.add(worldInfo.worldId);
    return [index];
  });
};

/** 端まで届かない写真の行の残りを埋める。渡せるワールドが無ければ、写真のワールドをぼかして続ける。 */
const createFiller = (
  worlds: number[],
  width: number,
  photoVisitIndex: number,
): Filler => {
  const visitIndexes = worlds.slice(
    0,
    Math.min(
      FILLER_MAX_WORLDS,
      Math.max(1, Math.floor(width / FILLER_MIN_WIDTH)),
    ),
  );
  return visitIndexes.length > 0
    ? { kind: 'worlds', width, visitIndexes }
    : { kind: 'fade', width, visitIndex: photoVisitIndex };
};

/** ワールドの絵だけの行。左の一覧が長い日は段を増やし、右に穴を空けない。 */
const worldRows = (
  worlds: number[],
  width: number,
  space: number,
): PhotoRow[] => {
  if (worlds.length === 1) {
    return [
      {
        height: Math.max(space, WORLD_ROW_HEIGHT.min),
        photos: [],
        filler: { kind: 'fade', width, visitIndex: worlds[0] },
      },
    ];
  }
  const count = clamp(
    Math.round(space / WORLD_ROW_HEIGHT.target),
    Math.ceil(worlds.length / FILLER_MAX_WORLDS),
    Math.max(1, Math.floor(worlds.length / 2)),
  );
  const height = Math.max(
    (space - PHOTO_GAP * (count - 1)) / count,
    WORLD_ROW_HEIGHT.min,
  );
  return splitEvenly(worlds, count).map((visitIndexes) => ({
    height,
    photos: [],
    filler: { kind: 'worlds', width, visitIndexes },
  }));
};

const layoutPhotos = ({
  visits,
  width,
  target,
  listHeight,
  fillerWorlds,
}: {
  visits: Visit[];
  width: number;
  target: number;
  /** 左の一覧の高さ。写真がこれより低くならないように行を高くする。 */
  listHeight: number;
  /** 写真で埋まらない場所に絵を出すワールド（訪問の添字） */
  fillerWorlds: number[];
}): PhotoRow[] => {
  const items = visits.flatMap(({ photos }, visitIndex) =>
    photos.map((photo, index) => ({
      photo,
      visitIndex,
      isFirstOfVisit: index === 0,
      aspectRatio: aspectRatioOf(photo),
    })),
  );
  if (items.length === 0) {
    return [];
  }

  const pack = (rowTarget: number) =>
    packRows(items, width, rowTarget).map((row) => ({
      row,
      natural: justifiedHeight(row, width),
      height: justifiedHeight(row, width),
    }));
  let packed = pack(target);
  for (
    let taller = target * 1.1;
    rowsHeight(packed) < listHeight * 0.92 && taller < target * 1.7;
    taller *= 1.1
  ) {
    packed = pack(taller);
  }

  const maxHeight = Math.max(target * 1.6, Math.min(listHeight, target * 2));
  return packed.map(({ row, natural }) => {
    const height = Math.min(natural, maxHeight);
    const photos = row.map((item) => ({
      photo: item.photo,
      visitIndex: item.visitIndex,
      isFirstOfVisit: item.isFirstOfVisit,
      width: item.aspectRatio * height,
    }));
    const used =
      photos.reduce((sum, photo) => sum + photo.width, 0) +
      PHOTO_GAP * (photos.length - 1);
    const rest = width - used;
    return {
      height,
      photos,
      filler:
        natural > maxHeight && rest > FILLER_MIN_WIDTH / 2
          ? createFiller(fillerWorlds, rest, row[row.length - 1].visitIndex)
          : null,
    };
  });
};

/** 左右に分けたときの右側。写真を並べ、一覧より低ければ撮らなかったワールドの絵で埋める。 */
const layoutSplitRows = (
  visits: Visit[],
  width: number,
  listHeight: number,
): PhotoRow[] => {
  const worlds = unphotographedWorlds(visits);
  const rows = layoutPhotos({
    visits,
    width,
    target: TARGET_ROW_HEIGHT.split,
    listHeight,
    fillerWorlds: worlds,
  });
  if (rows.length === 0) {
    return worldRows(worlds.length > 0 ? worlds : [0], width, listHeight);
  }
  const shown = new Set(
    rows.flatMap(({ filler }) =>
      filler?.kind === 'worlds' ? filler.visitIndexes : [],
    ),
  );
  const rest = worlds.filter((index) => !shown.has(index));
  const space = listHeight - rowsHeight(rows) - PHOTO_GAP;
  if (space < TAIL_MIN_HEIGHT) {
    return rows;
  }
  if (rest.length > 1 && space >= WORLD_ROW_HEIGHT.min) {
    return [...rows, ...worldRows(rest, width, space)];
  }
  const lastPhoto = rows.at(-1)?.photos.at(-1);
  return [
    ...rows,
    {
      height: space,
      photos: [],
      filler: {
        kind: 'fade',
        width,
        visitIndex: rest[0] ?? lastPhoto?.visitIndex ?? 0,
      },
    },
  ];
};

/** 日の区画の上端から、その写真の行の上端までの距離。その日に無い写真なら null。 */
export const photoOffsetInDay = (
  { height, mode, rows }: DayLayout,
  photoId: string,
): number | null => {
  const rowIndex = rows.findIndex(({ photos }) =>
    photos.some(({ photo }) => photo.id === photoId),
  );
  if (rowIndex === -1) {
    return null;
  }
  const rowsTop = mode === 'band' ? height - DAY_GAP - rowsHeight(rows) : 0;
  return (
    rowsTop +
    rows
      .slice(0, rowIndex)
      .reduce((sum, row) => sum + row.height + PHOTO_GAP, 0)
  );
};

const splitBand = (count: number, width: number): number[][] => {
  const perRow = Math.min(
    BAND_MAX_PER_ROW,
    Math.max(1, Math.floor(width / BAND_MIN_PANEL_WIDTH)),
  );
  // 最後の段だけ少なくならないように、各段へ均等に分ける。
  return splitEvenly(
    Array.from({ length: count }, (_, index) => index),
    Math.ceil(count / perRow),
  );
};

/**
 * 1 日分の配置を決める。
 * 画面外の日の高さの見積もりと実際の描画に同じ結果を使い、スクロール位置のずれを防ぐ。
 */
export const layoutDay = (
  day: GalleryDay,
  width: number,
  preferred: GalleryLayout,
): DayLayout => {
  const mode = width < SPLIT_MIN_WIDTH ? 'band' : preferred;
  if (mode === 'band') {
    const bandRows = splitBand(day.visits.length, width);
    const rows = layoutPhotos({
      visits: day.visits,
      width,
      target: TARGET_ROW_HEIGHT.band,
      listHeight: 0,
      // 訪れたワールドの絵は帯に出ているため、ここでは繰り返さない。
      fillerWorlds: [],
    });
    const bandHeight = bandRows.length * (BAND_ROW_HEIGHT + PHOTO_GAP);
    return {
      mode,
      listWidth: 0,
      listHeight: 0,
      bandRows,
      rows,
      height: DAY_HEADING_HEIGHT + bandHeight + rowsHeight(rows) + DAY_GAP,
    };
  }

  const listWidth = width < 860 ? 208 : 240;
  const listHeight = DAY_HEADING_HEIGHT + day.visits.length * VISIT_ROW_HEIGHT;
  const photoWidth = width - listWidth;
  const rows = layoutSplitRows(day.visits, photoWidth, listHeight);
  return {
    mode,
    listWidth,
    listHeight,
    bandRows: [],
    rows,
    height: Math.max(listHeight, rowsHeight(rows)) + DAY_GAP,
  };
};
