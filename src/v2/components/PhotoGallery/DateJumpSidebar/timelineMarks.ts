/** 端の目盛りの文字が切れない、上下の余白 */
export const TIMELINE_INSET = 20;

/** 文字どうしが重ならない間隔（12px の文字の行の高さ） */
const LABEL_GAP = 18;
/** 目盛りが 1 本の線につぶれない間隔 */
const TICK_GAP = 6;

export interface TimelineMark {
  /** `yyyy`・`yyyy-MM`・`yyyy-MM-dd` */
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
  for (const kind of kinds) {
    const group = candidates.filter((candidate) => candidate.kind === kind);
    // 文字の付く目盛りを先に置き、線だけの目盛りは残った隙間に入れる。
    if (kind !== 'day') {
      for (const { key, y } of group) {
        const labels = marks.filter((mark) => mark.labelled);
        if (hasRoom(labels, y, LABEL_GAP) && hasRoom(marks, y, TICK_GAP)) {
          marks.push({ key, kind, y, labelled: true });
        }
      }
    }
    for (const { key, y } of group) {
      if (hasRoom(marks, y, TICK_GAP)) {
        marks.push({ key, kind, y, labelled: false });
      }
    }
  }
  return marks.toSorted((a, b) => a.y - b.y);
};
