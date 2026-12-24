import { format, startOfDay, subHours } from 'date-fns';

import type { Photo } from '../../types/photo';
import type { GroupedPhoto, GroupedPhotos } from './useGroupPhotos';

/**
 * 1 日の始まりとみなす時刻。
 * 夜に遊んで日付をまたいだ訪問を、前日の続きとして同じ日にまとめる。
 */
export const DAY_STARTS_AT_HOUR = 5;

/** 1 回のワールド訪問。写真は撮った順に並ぶ。 */
export interface Visit {
  key: string;
  worldInfo: GroupedPhoto['worldInfo'];
  joinDateTime: Date;
  photos: Photo[];
}

/** 1 日分の訪問。訪問は訪れた順に並ぶ。 */
export interface GalleryDay {
  /** `yyyy-MM-dd` */
  key: string;
  date: Date;
  visits: Visit[];
  photoCount: number;
}

/** 訪問の時刻から、その訪問が属する日の 0 時を返す。 */
export const galleryDateOf = (joinDateTime: Date): Date =>
  startOfDay(subHours(joinDateTime, DAY_STARTS_AT_HOUR));

/**
 * 訪問を日ごとにまとめる。日は新しい順、日の中は訪れた順・撮った順に並べる。
 */
export const groupVisitsByDay = (groups: GroupedPhotos): GalleryDay[] => {
  const byDay = new Map<string, { date: Date; visits: Visit[] }>();
  for (const [key, group] of Object.entries(groups)) {
    const date = galleryDateOf(group.joinDateTime);
    const dayKey = format(date, 'yyyy-MM-dd');
    const day = byDay.get(dayKey) ?? { date, visits: [] };
    day.visits.push({
      key,
      worldInfo: group.worldInfo,
      joinDateTime: group.joinDateTime,
      photos: group.photos.toSorted(
        (a, b) => a.takenAt.getTime() - b.takenAt.getTime(),
      ),
    });
    byDay.set(dayKey, day);
  }
  return [...byDay.entries()]
    .map(([key, { date, visits }]) => ({
      key,
      date,
      visits: visits.toSorted(
        (a, b) => a.joinDateTime.getTime() - b.joinDateTime.getTime(),
      ),
      photoCount: visits.reduce((sum, visit) => sum + visit.photos.length, 0),
    }))
    .toSorted((a, b) => b.date.getTime() - a.date.getTime());
};
