import { describe, expect, it } from 'vitest';

import { VRChatPhotoPathObjectSchema } from './pathObject.js';

describe('VRChatPhotoPathObject', () => {
  describe('extractPhotoInfo', () => {
    it('正しい形式の写真ファイル名から情報を抽出できる', () => {
      const filePath =
        'VRChat_2023-12-01_14-30-45.123_wrld_12345678-1234-1234-1234-123456789abc.png';
      const info =
        VRChatPhotoPathObjectSchema.parse(filePath).extractPhotoInfo();

      expect(info).not.toBeNull();
      expect(info?.worldId).toBe('wrld_12345678-1234-1234-1234-123456789abc');
      // 日付の検証
      const expectedDate = new Date('2023-12-01T14:30:45.123');
      expect(info?.joinDate.getTime()).toBe(expectedDate.getTime());
    });

    it('不正な形式のファイル名はnullを返す', () => {
      const invalidPaths = [
        'VRChat_2023-12-01.png',
        'screenshot_2023-12-01.png',
        'VRChat_invalid_date_wrld_12345678-1234-1234-1234-123456789abc.png',
      ];

      for (const path of invalidPaths) {
        expect(
          VRChatPhotoPathObjectSchema.parse(path).extractPhotoInfo(),
        ).toBeNull();
      }
    });

    it('フルパスからも情報を抽出できる', () => {
      const filePath =
        '/home/user/Pictures/VRChat_2023-12-01_14-30-45.123_wrld_12345678-1234-1234-1234-123456789abc.png';
      const info =
        VRChatPhotoPathObjectSchema.parse(filePath).extractPhotoInfo();

      expect(info).not.toBeNull();
      expect(info?.worldId).toBe('wrld_12345678-1234-1234-1234-123456789abc');
    });
  });
});
