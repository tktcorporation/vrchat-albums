import * as fs from 'node:fs';
import * as os from 'node:os';

import { Transformer } from '@napi-rs/image';
import { Effect } from 'effect';
import * as path from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { getVRChatPhotoItemData } from './vrchatPhoto.service';

// 読み取りだけで atime が進む環境でも、明示的に記録したことを確かめる
const utimes = vi.hoisted(() => vi.fn());
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  utimes.mockImplementation(actual.utimes);
  return { ...actual, utimes };
});

const DAY = 24 * 60 * 60 * 1000;
const WIDTH = 32;

const writePhoto = async (
  photoPath: string,
  color: [number, number, number],
  modifiedAt: Date,
) => {
  const pixels = Buffer.from(
    Array.from({ length: 64 * 36 }, () => [...color, 255]).flat(),
  );
  fs.writeFileSync(
    photoPath,
    await Transformer.fromRgbaPixels(pixels, 64, 36).png(),
  );
  fs.utimesSync(photoPath, modifiedAt, modifiedAt);
};

describe('サムネイルのキャッシュ（実ファイルシステム）', () => {
  let tempDir: string;
  let photoPath: string;

  const read = () =>
    Effect.runPromise(getVRChatPhotoItemData({ photoPath, width: WIDTH }));
  /** 保存されたサムネイル。まだ無ければ undefined */
  const savedThumbnail = () => {
    const cacheDir = path.join(tempDir, 'vrchat-albums-thumbnails');
    const name = fs.existsSync(cacheDir)
      ? fs.readdirSync(cacheDir).find((file) => file.endsWith('.webp'))
      : undefined;
    return name && path.join(cacheDir, name);
  };
  /** サムネイルを作って保存し、作った時刻と使った時刻を過去にする */
  const saveThumbnail = async (daysAgo: number) => {
    const data = await read();
    const thumbnailPath = await vi.waitFor(() => {
      const saved = savedThumbnail();
      expect(saved).toBeDefined();
      return String(saved);
    });
    const savedAt = new Date(Date.now() - daysAgo * DAY);
    fs.utimesSync(thumbnailPath, savedAt, savedAt);
    return { data, thumbnailPath, savedAt };
  };

  beforeEach(async () => {
    utimes.mockClear();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vrchat-albums-cache-'));
    registerHost(createTestHost({ paths: { temp: tempDir } }));
    photoPath = path.join(
      tempDir,
      'VRChat_2024-01-15_10-00-00.000_1920x1080.png',
    );
    await writePhoto(photoPath, [200, 0, 0], new Date(Date.now() - 900 * DAY));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
    registerHost(createTestHost());
  });

  it('元の写真が変わらなければ、1 年前のサムネイルも作り直さない', async () => {
    const { data, thumbnailPath, savedAt } = await saveThumbnail(365);
    expect(await read()).toBe(data);
    expect(fs.statSync(thumbnailPath).mtimeMs).toBeCloseTo(
      savedAt.getTime(),
      0,
    );
  });

  it('元の写真が後から書き換えられたら作り直す', async () => {
    const { data } = await saveThumbnail(10);
    await writePhoto(photoPath, [0, 0, 200], new Date(Date.now() - 5 * DAY));
    expect(await read()).not.toBe(data);
  });

  it('元の写真を確かめられない間は、保存したサムネイルを使う', async () => {
    const { data } = await saveThumbnail(10);
    fs.rmSync(photoPath);
    expect(await read()).toBe(data);
  });

  it('更新日時が未来の写真を、読むたびに作り直さない', async () => {
    const { data } = await saveThumbnail(10);
    await writePhoto(photoPath, [0, 0, 200], new Date(Date.now() + 365 * DAY));
    expect(await read()).toBe(data);
  });

  it('使った時刻を記録し、作った時刻は変えない', async () => {
    const { thumbnailPath, savedAt } = await saveThumbnail(30);
    await read();
    await vi.waitFor(() => expect(utimes).toHaveBeenCalledOnce());
    await utimes.mock.results[0].value;
    const { atimeMs, mtimeMs } = fs.statSync(thumbnailPath);
    expect(atimeMs).toBeGreaterThan(Date.now() - DAY);
    expect(mtimeMs).toBeCloseTo(savedAt.getTime(), 0);
  });

  it('1 日以内に使ったサムネイルには、読むたびに書き込まない', async () => {
    await saveThumbnail(0.5);
    await read();
    await read();
    expect(utimes).not.toHaveBeenCalled();
  });
});
