/** 端の目盛りの文字が切れない、上下の余白 */
export const TIMELINE_INSET = 20;

/** 文字どうしが重ならない間隔（12px の文字の行の高さ） */
const LABEL_GAP = 18;
/** 目盛りが 1 本の線につぶれない間隔 */
const TICK_GAP = 6;

export interface TimelineMark {
  /** 置いた日の `yyyy-MM-dd` */
  key: string;
  kind: 'year' | 'month' | 'day';
  y: number;
  /** 文字を置く余裕があるか。無ければ目盛りの線だけを描く。 */
  labelled: boolean;
}

/** 日の並びの中での位置。日と日の間隔は、写真の枚数によらず等しくする。 */
export const timelineY = (index: number, count: number, height: number) => {
  const usable = Math.max(0, height - TIMELINE_INSET * 2);
  return count <= 1
    ? TIMELINE_INSET
    : TIMELINE_INSET + (index / (count - 1)) * usable;
};

/** `timelineY` の逆。端より外は端の日にする。 */
export const timelineIndexAt = (y: number, count: number, height: number) => {
  const usable = height - TIMELINE_INSET * 2;
  if (count <= 1 || usable <= 0) {
    return 0;
  }
  const index = Math.round(((y - TIMELINE_INSET) / usable) * (count - 1));
  return Math.min(count - 1, Math.max(0, index));
};

/**
 * 目盛りを、年・月・日の順に、間隔が足りる分だけ置く。
 *
 * 期間が短ければ日まで、長ければ月や年だけが残り、点が集まって線に見えることがない。
 */
export const layoutTimelineMarks = (
  dayKeys: readonly string[],
  height: number,
): TimelineMark[] => {
  if (height <= TIMELINE_INSET * 2) {
    return [];
  }
  const count = dayKeys.length;
  const candidates = dayKeys.map((key, index) => {
    const previous = dayKeys[index - 1];
    const kind: TimelineMark['kind'] =
      previous?.slice(0, 4) !== key.slice(0, 4)
        ? 'year'
        : previous.slice(0, 7) !== key.slice(0, 7)
          ? 'month'
          : 'day';
    return { key, kind, y: timelineY(index, count, height) };
  });

  // 日は一部だけ残すと「写真のない日」に見えるので、全部置けないときは 1 つも置かない。
  const pitch = count > 1 ? timelineY(1, count, height) - TIMELINE_INSET : 0;
  const kinds: TimelineMark['kind'][] =
    pitch < TICK_GAP ? ['year', 'month'] : ['year', 'month', 'day'];

  const marks: TimelineMark[] = [];
  const hasRoom = (placed: readonly TimelineMark[], y: number, gap: number) =>
    placed.every((mark) => Math.abs(mark.y - y) >= gap);
  const hasLabelRoom = (y: number) =>
    hasRoom(
      marks.filter((mark) => mark.labelled),
      y,
      LABEL_GAP,
    ) && hasRoom(marks, y, TICK_GAP);

  // 年の最初の日に文字を置けないとき（年が明けた直後など）は、その年で次に置ける月へ送る。
  // 年の文字を抜かすと、下に続く月が隣の年のものに読める。
  const years = Map.groupBy(
    candidates.filter(({ kind }) => kind !== 'day'),
    ({ key }) => key.slice(0, 4),
  );
  for (const starts of years.values()) {
    const start = starts.find(({ y }) => hasLabelRoom(y));
    if (start) {
      marks.push({ key: start.key, y: start.y, kind: 'year', labelled: true });
    }
  }
  for (const kind of kinds) {
    const group = candidates.filter((candidate) => candidate.kind === kind);
    if (kind === 'month') {
      for (const { key, y } of group) {
        if (hasLabelRoom(y)) {
          marks.push({ key, kind, y, labelled: true });
        }
      }
    }
    // 線だけの目盛りは、文字の付く目盛りの後で残った隙間に入れる。
    for (const { key, y } of group) {
      if (hasRoom(marks, y, TICK_GAP)) {
        marks.push({ key, kind, y, labelled: false });
      }
    }
  }
  return marks.toSorted((a, b) => a.y - b.y);
};
