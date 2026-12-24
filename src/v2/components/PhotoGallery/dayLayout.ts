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
/** 写真の上に置く、ワールドの見出しの高さ */
const WORLD_HEADING_HEIGHT = 26;
/** 写真の行の高さの目安 */
const TARGET_ROW_HEIGHT = 176;
/** 1 行に収める写真の上限。計算量を写真の枚数に比例させる。 */
const MAX_PHOTOS_PER_ROW = 26;
/** 余りを埋めるワールドの絵の上限と、1 枚の最小の幅 */
const FILLER_MAX_WORLDS = 5;
const FILLER_MIN_WIDTH = 84;
/** ワールドの絵だけの行の高さ。左の一覧が長い日は、右に穴が空かないように目安より高くする。 */
const WORLD_ROW_HEIGHT = { min: 132, target: 176 } as const;
/** これより低い余りは、日と日の間の余白に見えるため埋めない。 */
const TAIL_MIN_HEIGHT = 64;

export interface PhotoBox {
  photo: Photo;
  visitIndex: number;
  /** その訪問の最初の写真。上にワールドの見出しを置く。 */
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
  /** 写真の上に置く見出しの高さ。ワールドが変わらない行は 0 */
  headingHeight: number;
  /** 写真の高さ */
  height: number;
  photos: PhotoBox[];
  filler: Filler | null;
}

export interface DayLayout {
  /** 右の写真の場所の幅 */
  photoWidth: number;
  /** 日の区画全体の高さ（下の余白を含む） */
  height: number;
  listWidth: number;
  /** 左の一覧の高さ（日付の見出しを含む） */
  listHeight: number;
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

/** 見出しを含む行の高さ */
export const rowHeight = ({
  headingHeight,
  height,
}: Pick<PhotoRow, 'headingHeight' | 'height'>): number =>
  headingHeight + height;

const rowsHeight = (
  rows: Pick<PhotoRow, 'headingHeight' | 'height'>[],
): number =>
  rows.reduce((sum, row) => sum + rowHeight(row), 0) +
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
        headingHeight: 0,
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
    headingHeight: 0,
    height,
    photos: [],
    filler: { kind: 'worlds', width, visitIndexes },
  }));
};

const layoutPhotos = ({
  visits,
  width,
  listHeight,
  fillerWorlds,
}: {
  visits: Visit[];
  width: number;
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
      headingHeight: row.some(({ isFirstOfVisit }) => isFirstOfVisit)
        ? WORLD_HEADING_HEIGHT
        : 0,
      natural: justifiedHeight(row, width),
      height: justifiedHeight(row, width),
    }));
  let packed = pack(TARGET_ROW_HEIGHT);
  for (
    let taller = TARGET_ROW_HEIGHT * 1.1;
    rowsHeight(packed) < listHeight * 0.92 && taller < TARGET_ROW_HEIGHT * 1.7;
    taller *= 1.1
  ) {
    packed = pack(taller);
  }

  return packed.map(({ row, headingHeight, natural }) => {
    const maxHeight = Math.max(
      TARGET_ROW_HEIGHT * 1.6,
      Math.min(listHeight - headingHeight, TARGET_ROW_HEIGHT * 2),
    );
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
      headingHeight,
      height,
      photos,
      filler:
        natural > maxHeight && rest > FILLER_MIN_WIDTH / 2
          ? createFiller(fillerWorlds, rest, row[row.length - 1].visitIndex)
          : null,
    };
  });
};

/** 一覧の右側。写真を並べ、一覧より低ければ撮らなかったワールドの絵で埋める。 */
const layoutRows = (
  visits: Visit[],
  width: number,
  listHeight: number,
): PhotoRow[] => {
  const worlds = unphotographedWorlds(visits);
  const rows = layoutPhotos({
    visits,
    width,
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
      headingHeight: 0,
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

/** 行の中で、同じ訪問の写真が続く範囲 */
export interface VisitSpan {
  visitIndex: number;
  width: number;
  /** 訪問の最初の写真を含む。前の行からの続きなら false */
  isStart: boolean;
}

/** 1 行の写真を、訪問ごとの範囲にまとめる。 */
export const visitSpans = ({ photos }: Pick<PhotoRow, 'photos'>): VisitSpan[] =>
  photos.reduce<VisitSpan[]>((spans, { visitIndex, isFirstOfVisit, width }) => {
    const last = spans.at(-1);
    if (last?.visitIndex === visitIndex) {
      last.width += PHOTO_GAP + width;
    } else {
      spans.push({ visitIndex, width, isStart: isFirstOfVisit });
    }
    return spans;
  }, []);

/** 名前を読ませるのに足りる見出しの幅。これより広い分は、隣の細い写真の見出しに貸せる。 */
const HEADING_LABEL_WIDTH = 168;

export interface HeadingCell {
  /** null は写真の無い行末の空き */
  span: VisitSpan | null;
  /** 名前が長いとき、写真の幅を超えて広げてよい上限。超えないなら null */
  maxWidth: number | null;
}

/** 幅を貸し借りする、隣り合った見出し。まとまりの左端と幅は写真に揃う。 */
export interface HeadingGroup {
  width: number;
  cells: HeadingCell[];
}

interface HeadingSlot {
  span: VisitSpan | null;
  width: number;
}

/** 隣の見出しに貸せる幅。写真の上では、自分の見出しと分かる幅を残す。 */
const lendableWidth = (slot: HeadingSlot | undefined): number =>
  slot ? slot.width - (slot.span ? HEADING_LABEL_WIDTH : 0) : 0;

/**
 * 1 行の見出しの並べ方。
 * 名前が入りきらない細い写真の見出しは、隣の広い見出しの余りまで広げる。右で足りれば右へ、足りなければ広く取れるほうへ広げる。
 * 隣も細ければ広げない。広げると、見出しが別のワールドの写真の上に出てしまう。
 */
export const headingGroups = (
  row: Pick<PhotoRow, 'photos'>,
  rowWidth: number,
): HeadingGroup[] => {
  const spans = visitSpans(row);
  const slots: HeadingSlot[] = spans.map((span) => ({
    span,
    width: span.width,
  }));
  const rest =
    rowWidth -
    slots.reduce((sum, { width }) => sum + width + PHOTO_GAP, -PHOTO_GAP);
  if (rest > PHOTO_GAP) {
    slots.push({ span: null, width: rest - PHOTO_GAP });
  }
  /** 幅を借りる相手。借りないなら自分 */
  const lenderOf = (index: number) => {
    const missing = HEADING_LABEL_WIDTH - slots[index].width;
    const left = lendableWidth(slots[index - 1]);
    const right = lendableWidth(slots[index + 1]);
    if (!slots[index].span || missing <= 0 || Math.max(left, right) <= 0) {
      return index;
    }
    return right >= Math.min(missing, left) ? index + 1 : index - 1;
  };

  return slots
    .map((_, lender) =>
      slots.flatMap((slot, index) =>
        lenderOf(index) === lender
          ? [{ ...slot, isLender: index === lender }]
          : [],
      ),
    )
    .filter((members) => members.length > 0)
    .map((members) => {
      const lender = members.find(({ isLender }) => isLender);
      const share = lender
        ? Math.floor(lendableWidth(lender) / (members.length - 1))
        : 0;
      return {
        width:
          members.reduce((sum, { width }) => sum + width, 0) +
          PHOTO_GAP * (members.length - 1),
        cells: members.map(({ span, width, isLender }) => ({
          span,
          maxWidth: isLender
            ? null
            : Math.min(HEADING_LABEL_WIDTH, width + share),
        })),
      };
    });
};

/** 左の一覧の幅。拡大して幅が狭くなっても、写真の場所を一覧より広く残す。 */
const listWidthOf = (width: number): number => {
  if (width < 620) {
    return Math.round(width / 3);
  }
  return width < 860 ? 208 : 240;
};

/**
 * 1 日分の配置を決める。
 * 画面外の日の高さの見積もりと実際の描画に同じ結果を使い、スクロール位置のずれを防ぐ。
 */
export const layoutDay = (day: GalleryDay, width: number): DayLayout => {
  const listWidth = listWidthOf(width);
  const listHeight = DAY_HEADING_HEIGHT + day.visits.length * VISIT_ROW_HEIGHT;
  const photoWidth = width - listWidth;
  const rows = layoutRows(day.visits, photoWidth, listHeight);
  return {
    photoWidth,
    listWidth,
    listHeight,
    rows,
    height: Math.max(listHeight, rowsHeight(rows)) + DAY_GAP,
  };
};

/** その日の上端から `offset` px 進んだ位置で、もう上へ流れた行にある写真の枚数 */
export const countPhotosAbove = (
  { rows }: DayLayout,
  offset: number,
): number => {
  let rowEnd = 0;
  let count = 0;
  for (const { height, photos } of rows) {
    rowEnd += height;
    if (rowEnd > offset) {
      break;
    }
    count += photos.length;
    rowEnd += PHOTO_GAP;
  }
  return count;
};
