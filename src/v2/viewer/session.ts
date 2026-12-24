import { z } from 'zod';

import type { Visit } from '../components/PhotoGallery/dayGroups';
import { isPhotoLoaded, type Photo } from '../types/photo';

/**
 * 一覧の画面から写真のウィンドウへ渡す「どの写真を、どの順で見るか」。
 *
 * 開いた時点の一覧を写し取る。開いている間に一覧を絞り込んでも、見ている並びは変わらない。
 * ウィンドウの間では JSON の文字列で受け渡す（数万枚でも 1 つの文字列なら、preload の境界で
 * 1 件ずつ複製されずに済む）。
 */
const ViewerSessionSchema = z.object({
  photos: z.array(
    z.object({
      id: z.string(),
      path: z.string(),
      name: z.string(),
      width: z.number(),
      height: z.number(),
      takenAt: z.coerce.date(),
      /** `visits` の中の位置 */
      visit: z.number().int().nonnegative(),
    }),
  ),
  visits: z.array(
    z.object({
      key: z.string(),
      worldInfo: z
        .object({
          worldId: z.string(),
          worldName: z.string(),
          worldInstanceId: z.string(),
        })
        .nullable(),
      joinDateTime: z.coerce.date(),
    }),
  ),
  /** 最初に見せる写真 */
  startId: z.string(),
});

export type ViewerSession = z.infer<typeof ViewerSessionSchema>;
export type ViewerPhoto = ViewerSession['photos'][number];
export type ViewerVisit = ViewerSession['visits'][number];

/** 一覧に並んでいる順に写真を集める。パスをまだ読んでいない写真は開けないので含めない。 */
export const buildViewerSession = (
  visits: readonly Visit[],
  start: Photo,
): ViewerSession => ({
  visits: visits.map(({ key, worldInfo, joinDateTime }) => ({
    key,
    worldInfo,
    joinDateTime,
  })),
  photos: visits.flatMap(({ photos }, visit) =>
    photos.filter(isPhotoLoaded).map((photo) => ({
      id: photo.id,
      path: photo.photoPath.value,
      name: photo.fileNameWithExt.value,
      width: photo.width,
      height: photo.height,
      takenAt: photo.takenAt,
      visit,
    })),
  ),
  startId: start.id,
});

export const parseViewerSession = (json: string): ViewerSession =>
  ViewerSessionSchema.parse(JSON.parse(json));
