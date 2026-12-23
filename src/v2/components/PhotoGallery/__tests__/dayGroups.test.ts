import { describe, expect, it } from 'vitest';

import type { Photo } from '../../../types/photo';
import { groupVisitsByDay } from '../dayGroups';
import type { GroupedPhoto } from '../useGroupPhotos';

const photoAt = (id: string, takenAt: Date) => ({ id, takenAt }) as Photo;
const visit = (joinDateTime: Date, photos: Photo[] = []): GroupedPhoto => ({
  joinDateTime,
  photos,
  worldInfo: {
    worldId: `wrld_${joinDateTime.getTime()}`,
    worldName: 'World',
    worldInstanceId: '1',
  },
});

describe('groupVisitsByDay', () => {
  it('朝 5 時より前の訪問は前日の夜にまとめる', () => {
    const days = groupVisitsByDay({
      a: visit(new Date(2026, 11, 20, 22, 0)),
      b: visit(new Date(2026, 11, 21, 4, 59)),
      c: visit(new Date(2026, 11, 21, 5, 0)),
    });
    expect(days.map(({ key, visits }) => [key, visits.length])).toEqual([
      ['2026-12-21', 1],
      ['2026-12-20', 2],
    ]);
  });

  it('日は新しい順、訪問は訪れた順、写真は撮った順に並ぶ', () => {
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
    const days = groupVisitsByDay({
      late: visit(at(20, 23), [
        photoAt('2', new Date(2026, 11, 20, 23, 30)),
        photoAt('1', new Date(2026, 11, 20, 23, 10)),
      ]),
      early: visit(at(20, 21)),
      newer: visit(at(21, 21)),
    });
    expect(days.map(({ key }) => key)).toEqual(['2026-12-21', '2026-12-20']);
    expect(days[1].visits.map(({ key }) => key)).toEqual(['early', 'late']);
    expect(days[1].visits[1].photos.map(({ id }) => id)).toEqual(['1', '2']);
    expect(days[1].photoCount).toBe(2);
  });
});
