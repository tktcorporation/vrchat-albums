import { describe, expect, it } from 'vitest';

import {
  layoutTimelineMarks,
  TIMELINE_INSET,
  timelineIndexAt,
  timelineY,
} from './timelineMarks';

/** 新しい順に、step 日おきの日付を count 日ぶん作る */
const daysOf = (count: number, step: number, newest = 22): string[] =>
  Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(2026, 11, newest - index * step))
      .toISOString()
      .slice(0, 10),
  );

const gapsOf = (ys: number[]): number[] => {
  const sorted = [...ys].sort((a, b) => a - b);
  return sorted.slice(1).map((y, index) => y - sorted[index]);
};

describe('timelineY / timelineIndexAt', () => {
  it('最初と最後の日を、上下の端から同じ余白に置く', () => {
    expect(timelineY(0, 470, 748)).toBe(TIMELINE_INSET);
    expect(timelineY(469, 470, 748)).toBe(748 - TIMELINE_INSET);
  });

  it('置いた位置を押すと同じ日に戻る', () => {
    for (let index = 0; index < 470; index += 1) {
      expect(timelineIndexAt(timelineY(index, 470, 748), 470, 748)).toBe(index);
    }
  });

  it('余白を押すと端の日になる', () => {
    expect(timelineIndexAt(0, 470, 748)).toBe(0);
    expect(timelineIndexAt(748, 470, 748)).toBe(469);
  });

  it.each([0, 1])('%d 日でも壊れない', (count) => {
    expect(timelineIndexAt(300, count, 748)).toBe(0);
    expect(Number.isFinite(timelineY(0, count, 748))).toBe(true);
  });
});

describe('layoutTimelineMarks', () => {
  it.each([
    ['3年半・高い画面', daysOf(470, 3), 748],
    ['3年半・低い画面', daysOf(470, 3), 280],
    ['10年', daysOf(1800, 2), 748],
    ['30年・低い画面', daysOf(1200, 9), 280],
    ['1か月半', daysOf(16, 3), 748],
  ])('%s: 文字も目盛りも重ならない', (_, days, height) => {
    const marks = layoutTimelineMarks(days, height);
    const labelled = marks.filter((mark) => mark.labelled);
    expect(labelled.length).toBeGreaterThan(0);
    expect(Math.min(...gapsOf(labelled.map(({ y }) => y)))).toBeGreaterThan(17);
    expect(Math.min(...gapsOf(marks.map(({ y }) => y)))).toBeGreaterThan(5);
  });

  it('年が明けた直後でも、月の文字は自分の年の文字より下に並ぶ', () => {
    for (const height of [280, 548, 748]) {
      for (let newest = 1; newest <= 400; newest += 3) {
        const labelled = layoutTimelineMarks(
          daysOf(470, 3, newest),
          height,
        ).filter((mark) => mark.labelled);
        let year = '';
        for (const { key, kind } of labelled) {
          if (kind === 'year') {
            year = key.slice(0, 4);
          }
          expect(key.slice(0, 4)).toBe(year);
        }
      }
    }
  });

  it('日が少なければ日の目盛りも出し、多ければ省く', () => {
    const kinds = (days: string[]) =>
      layoutTimelineMarks(days, 748).map(({ kind }) => kind);
    expect(kinds(daysOf(16, 3))).toContain('day');
    expect(kinds(daysOf(470, 3))).not.toContain('day');
  });

  it('高さを測る前と、日が無いときは何も置かない', () => {
    expect(layoutTimelineMarks(daysOf(16, 3), 0)).toEqual([]);
    expect(layoutTimelineMarks([], 748)).toEqual([]);
  });
});
