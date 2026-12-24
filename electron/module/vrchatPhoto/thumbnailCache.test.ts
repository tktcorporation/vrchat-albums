import * as fs from 'node:fs';
import * as os from 'node:os';

import { Transformer } from '@napi-rs/image';
import { Effect } from 'effect';
import * as path from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { getVRChatPhotoItemData } from './vrchatPhoto.service';

const { utimes, readHook } = vi.hoisted(() => ({
  // 読み取りだけで atime が進む環境でも、明示的に記録したことを確かめる
  utimes: vi.fn(),
  readHook: {
    afterRead: undefined as ((filePath: string) => Promise<void>) | undefined,
  },
}));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  utimes.mockImplementation(actual.utimes);
  return {
    ...actual,
    utimes,
    readFile: async (filePath: string) => {
      const data = await actual.readFile(filePath);
      await readHook.afterRead?.(filePath);
      return data;
    },
  };
});

const DAY = 24 * 60 * 60 * 1000;
const WIDTH = 32;
type Color = [number, number, number];
const RED: Color = [200, 0, 0];
const BLUE: Color = [0, 0, 200];

const solidImage = (color: Color, width: number, height: number) =>
  Transformer.fromRgbaPixels(
    Buffer.from(
      Array.from({ length: width * height }, () => [...color, 255]).flat(),
    ),
    width,
    height,
  );
const toDataUrl = (webp: Buffer) =>
  `data:image/webp;base64,${webp.toString('base64')}`;
const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

describe('サムネイルのキャッシュ（実ファイルシステム）', () => {
  let tempDir: string;
  let photosRoot: string;
  let photoPath: string;
  let cacheDir: string;
  let bluePng: Buffer;

  const read = () =>
    Effect.runPromise(getVRChatPhotoItemData({ photoPath, width: WIDTH }));
  /** 保存が終わったサムネイルの場所 */
  const waitForSaved = () =>
    vi.waitFor(() => {
      const saved = fs
        .readdirSync(cacheDir)
        .find((name) => name.endsWith('.webp'));
      expect(saved).toBeDefined();
      return path.join(cacheDir, String(saved));
    });
  /**
   * 写真から作ったものと見分けの付くサムネイルを、過去に保存した状態にする。
   * @returns 保存したものを返したときの値
   */
  const placeSavedThumbnail = async (savedAt: Date) => {
    await read();
    const thumbnailPath = await waitForSaved();
    const marker = await solidImage([0, 200, 0], WIDTH, WIDTH).webp(80);
    fs.writeFileSync(thumbnailPath, marker);
    fs.utimesSync(thumbnailPath, savedAt, savedAt);
    utimes.mockClear();
    return { saved: toDataUrl(marker), thumbnailPath };
  };

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vrchat-albums-cache-'));
    registerHost(
      createTestHost({
        paths: {
          userData: path.join(tempDir, 'userData'),
          temp: path.join(tempDir, 'temp'),
        },
      }),
    );
    fs.mkdirSync(path.join(tempDir, 'userData'));
    cacheDir = path.join(tempDir, 'userData', 'thumbnails');
    photosRoot = path.join(tempDir, 'drive', 'VRChat');
    photoPath = path.join(
      photosRoot,
      '2024-01',
      'VRChat_2024-01-15_10-00-00.000_1920x1080.png',
    );
    fs.mkdirSync(path.dirname(photoPath), { recursive: true });
    fs.writeFileSync(photoPath, await solidImage(RED, 64, 36).png());
    fs.utimesSync(photoPath, daysAgo(900), daysAgo(900));
    bluePng = await solidImage(BLUE, 64, 36).png();
  });

  afterEach(() => {
    readHook.afterRead = undefined;
    // 応答を待たせずに保存を続けているので、重なったら少し待って消し直す
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
    registerHost(createTestHost());
  });

  it('元の写真が変わらなければ、1 年前に保存したものを使う', async () => {
    const { saved } = await placeSavedThumbnail(daysAgo(365));
    expect(await read()).toBe(saved);
  });

  it('元の写真が後から書き換えられたら作り直す', async () => {
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    fs.utimesSync(photoPath, daysAgo(5), daysAgo(5));
    expect(await read()).not.toBe(saved);
  });

  it('作っている間に写真が書き換えられたら、次に使うときに作り直す', async () => {
    readHook.afterRead = async (filePath) => {
      if (filePath === photoPath) {
        readHook.afterRead = undefined;
        // 読み始め・書き換え・保存の順が、更新日時の粗い OS でも入れ替わらないように間を空ける
        await sleep(20);
        const rewrittenAt = new Date();
        fs.writeFileSync(photoPath, bluePng);
        fs.utimesSync(photoPath, rewrittenAt, rewrittenAt);
        await sleep(20);
      }
    };
    const red = await read();
    await waitForSaved();
    expect(await read()).not.toBe(red);
  });

  it.each([
    ['写真', () => photoPath],
    ['写真の入ったフォルダ', () => path.dirname(photoPath)],
  ])('%sが消されたら、保存したものを使わない', async (_, target) => {
    await placeSavedThumbnail(daysAgo(10));
    fs.rmSync(target(), { recursive: true });
    await expect(read()).rejects.toThrow('InputFileIsMissing');
  });

  it('ドライブごと見えない間は、保存したものを使う', async () => {
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    fs.rmSync(path.join(tempDir, 'drive'), { recursive: true });
    expect(await read()).toBe(saved);
  });

  it('更新日時が未来の写真を、読むたびに作り直さない', async () => {
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    fs.utimesSync(photoPath, daysAgo(-365), daysAgo(-365));
    expect(await read()).toBe(saved);
  });

  it.each([
    ['空', 0],
    ['途中まで', 40],
  ])('保存したファイルが%sなら作り直す', async (_, size) => {
    const { thumbnailPath } = await placeSavedThumbnail(daysAgo(10));
    fs.truncateSync(thumbnailPath, size);
    fs.utimesSync(thumbnailPath, daysAgo(10), daysAgo(10));
    const data = await read();
    expect(data).toBe(
      toDataUrl(
        await new Transformer(fs.readFileSync(photoPath))
          .resize(WIDTH)
          .webp(80),
      ),
    );
  });

  it('使った時刻を記録し、保存した時刻は変えない', async () => {
    const savedAt = daysAgo(30);
    const { thumbnailPath } = await placeSavedThumbnail(savedAt);
    await read();
    await vi.waitFor(() => expect(utimes).toHaveBeenCalledOnce());
    await utimes.mock.results[0].value;
    const { atimeMs, mtimeMs } = fs.statSync(thumbnailPath);
    expect(atimeMs).toBeGreaterThan(Date.now() - DAY);
    expect(mtimeMs).toBeCloseTo(savedAt.getTime(), 0);
  });

  it('1 日以内に使ったサムネイルには、読むたびに書き込まない', async () => {
    await placeSavedThumbnail(daysAgo(0.5));
    await read();
    await read();
    expect(utimes).not.toHaveBeenCalled();
  });

  it('一時ディレクトリに残るサムネイルを引き継ぐ', async () => {
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    fs.mkdirSync(path.join(tempDir, 'temp'));
    fs.renameSync(
      cacheDir,
      path.join(tempDir, 'temp', 'vrchat-albums-thumbnails'),
    );
    expect(await read()).toBe(saved);
    expect(fs.readdirSync(path.join(tempDir, 'temp'))).toEqual([]);
  });
});
