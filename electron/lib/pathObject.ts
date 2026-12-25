import * as datefns from 'date-fns';
import { z } from 'zod';

import { BaseValueObject } from './baseValueObject.js';

/**
 * VRChat の写真ファイルのパス
 *
 * @see electron/module/vrchatLog/fileHandlers/photoLogImporter.ts - 利用箇所
 */
class VRChatPhotoPathObject extends BaseValueObject<
  'VRChatPhotoPathObject',
  string
> {
  /**
   * 写真ファイル名からワールドIDと日時を抽出
   * @param filePath 写真ファイルのパス
   * @returns ワールドIDと参加日時、または null
   */
  extractPhotoInfo(): {
    worldId: string;
    joinDate: Date;
  } | null {
    const regex =
      /VRChat_(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.\d{3})_wrld_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[a-z]+/;
    const matches = this.value.match(regex);
    if (!matches) {
      return null;
    }

    // ファイル名の日時はlocal timeなので、そのままパース
    const joinDate = datefns.parse(
      matches[1],
      'yyyy-MM-dd_HH-mm-ss.SSS',
      new Date(),
    );
    const worldId = `wrld_${matches[2]}`;

    return { worldId, joinDate };
  }
}

/**
 * ValueObject を直接作ってしまえないように type のみ export する
 */
export type { VRChatPhotoPathObject };

export const VRChatPhotoPathObjectSchema = z
  .string()
  .transform((val) => new VRChatPhotoPathObject(val));
