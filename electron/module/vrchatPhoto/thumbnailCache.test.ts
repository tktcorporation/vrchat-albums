import * as fs from 'node:fs';
import * as os from 'node:os';

import { Transformer } from '@napi-rs/image';
import { Effect } from 'effect';
import * as path from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { getVRChatPhotoItemData } from './vrchatPhoto.service';

const { utimes, readHook, photoDirs } = vi.hoisted(() => ({
  photoDirs: { main: '', extra: [] as string[] },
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

vi.mock('../settingStore', () => ({
  getSettingStore: () => ({
    getVRChatPhotoDir: () => photoDirs.main,
    getVRChatPhotoExtraDirList: () =>
      photoDirs.extra.map((value) => ({ value })),
  }),
}));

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
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

describe('サムネイルのキャッシュ（実ファイルシステム）', () => {
  let tempDir: string;
  let driveDir: string;
  let photosRoot: string;
  let photoPath: string;
  let cacheDir: string;

  const read = () =>
    Effect.runPromise(getVRChatPhotoItemData({ photoPath, width: WIDTH }));
  const createThumbnail = async () =>
    toDataUrl(
      await new Transformer(fs.readFileSync(photoPath))
        .fastResize({ width: WIDTH })
        .webp(80),
    );
  /**
   * 写真のサムネイルを保存し、作り直したものと見分けの付く中身に入れ替える。
   * @returns 保存したものを返したときの値
   */
  const placeSavedThumbnail = async (usedAt: Date) => {
    await read();
    const thumbnailPath = await vi.waitFor(() => {
      const name = fs.readdirSync(cacheDir).find((n) => n.endsWith('.webp'));
      expect(name).toBeDefined();
      return path.join(cacheDir, String(name));
    });
    const { mtime } = fs.statSync(thumbnailPath);
    const marker = await solidImage([0, 200, 0], WIDTH, WIDTH).webp(80);
    fs.writeFileSync(thumbnailPath, marker);
    fs.utimesSync(thumbnailPath, usedAt, mtime);
    utimes.mockClear();
    return { saved: toDataUrl(marker), thumbnailPath };
  };
  const placePhoto = async (root: string) => {
    photosRoot = root;
    photoPath = path.join(
      root,
      '2024-01',
      'VRChat_2024-01-15_10-00-00.000_1920x1080.png',
    );
    fs.mkdirSync(path.dirname(photoPath), { recursive: true });
    fs.writeFileSync(photoPath, await solidImage(RED, 64, 36).png());
    fs.utimesSync(photoPath, daysAgo(900), daysAgo(900));
    fs.mkdirSync(path.join(root, '2024-02'));
  };

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vrchat-albums-cache-'));
    utimes.mockClear();
    registerHost(createTestHost({ paths: { userData: tempDir } }));
    cacheDir = path.join(tempDir, 'thumbnails');
    driveDir = path.join(tempDir, 'drive');
    photoDirs.main = path.join(driveDir, 'VRChat');
    photoDirs.extra = [];
    await placePhoto(photoDirs.main);
  });

  afterEach(() => {
    readHook.afterRead = undefined;
    // 応答を待たせずに保存を続けているので、重なったら少し待って消し直す
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
    registerHost(createTestHost());
  });

  it.each([
    ['横長', 64, 36, 18],
    ['縦長', 36, 64, 56],
  ])(
    '%sの写真を、縦横の比を保って幅に合わせる',
    async (_, width, height, expected) => {
      fs.writeFileSync(photoPath, await solidImage(RED, width, height).png());
      const webp = Buffer.from((await read()).split(',')[1], 'base64');
      const thumbnail = new Transformer(webp);
      expect(await thumbnail.metadata()).toMatchObject({
        width: WIDTH,
        height: expected,
      });
      const [r, g, b] = await thumbnail.rawPixels();
      RED.forEach((value, i) =>
        expect(Math.abs([r, g, b][i] - value)).toBeLessThan(8),
      );
    },
  );

  it('元の写真が変わらなければ、1 年使っていなくても作り直さない', async () => {
    const { saved } = await placeSavedThumbnail(daysAgo(365));
    expect(await read()).toBe(saved);
  });

  it('日付の情報を失って 1904 年になった写真も、読むたびに作り直さない', async () => {
    const lostDate = new Date('1904-01-01T00:00:00Z');
    fs.utimesSync(photoPath, lostDate, lostDate);
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    expect(await read()).toBe(saved);
    await vi.waitFor(() => expect(utimes).toHaveBeenCalled());
    await utimes.mock.results[0].value;
    expect(await read()).toBe(saved);
  });

  it.each([
    ['新しい', 5],
    ['古い', 1200],
  ])('元の写真が%s日付のものに変わったら作り直す', async (_, days) => {
    await placeSavedThumbnail(daysAgo(10));
    fs.writeFileSync(photoPath, await solidImage(BLUE, 64, 36).png());
    fs.utimesSync(photoPath, daysAgo(days), daysAgo(days));
    expect(await read()).toBe(await createThumbnail());
  });

  it('作っている間に写真が書き換えられたら、次に使うときに作り直す', async () => {
    const bluePng = await solidImage(BLUE, 64, 36).png();
    readHook.afterRead = async (filePath) => {
      if (filePath === photoPath) {
        readHook.afterRead = undefined;
        fs.writeFileSync(photoPath, bluePng);
      }
    };
    await read();
    await vi.waitFor(() => expect(fs.readdirSync(cacheDir)).toHaveLength(1));
    expect(await read()).toBe(await createThumbnail());
  });

  it.each([
    ['写真', () => photoPath],
    ['写真の入ったフォルダ', () => path.dirname(photoPath)],
  ])('%sが消されたら、保存したものを使わない', async (_, target) => {
    await placeSavedThumbnail(daysAgo(10));
    fs.rmSync(target(), { recursive: true });
    await expect(read()).rejects.toThrow('InputFileIsMissing');
  });

  it.each([
    [
      '写真フォルダごと見えない',
      () => fs.rmSync(driveDir, { recursive: true }),
    ],
    [
      '空の写真フォルダだけが残っている',
      () => {
        fs.rmSync(photosRoot, { recursive: true });
        fs.mkdirSync(photosRoot);
      },
    ],
  ])('%s間は、保存したものを使う', async (_, unplug) => {
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    unplug();
    expect(await read()).toBe(saved);
  });

  it('追加の写真フォルダが見えない間も、保存したものを使う', async () => {
    const extraRoot = path.join(tempDir, 'extra', 'photos');
    photoDirs.extra = [extraRoot];
    await placePhoto(extraRoot);
    const { saved } = await placeSavedThumbnail(daysAgo(10));
    fs.rmSync(path.join(tempDir, 'extra'), { recursive: true });
    expect(await read()).toBe(saved);
  });

  // Windows では、同じ状況の stat が ENOENT（写真が無い）になる
  it.skipIf(process.platform === 'win32')(
    '写真を確かめられないときは、保存したものを使う',
    async () => {
      const { saved } = await placeSavedThumbnail(daysAgo(10));
      // フォルダのあった場所がファイルになると、stat は ENOTDIR で失敗する
      fs.rmSync(path.dirname(photoPath), { recursive: true });
      fs.writeFileSync(path.dirname(photoPath), '');
      expect(await read()).toBe(saved);
    },
  );

  it.each([
    ['空', 0],
    ['途中まで', 40],
  ])('保存したファイルが%sなら作り直す', async (_, size) => {
    const { thumbnailPath } = await placeSavedThumbnail(daysAgo(10));
    const { mtime } = fs.statSync(thumbnailPath);
    fs.truncateSync(thumbnailPath, size);
    fs.utimesSync(thumbnailPath, mtime, mtime);
    expect(await read()).toBe(await createThumbnail());
  });

  it('昔の写真から作ったばかりのサムネイルも、使った時刻は今にする', async () => {
    await read();
    await vi.waitFor(() => expect(utimes).toHaveBeenCalled());
    const [, usedAt] = utimes.mock.lastCall ?? [];
    expect(usedAt.getTime()).toBeGreaterThan(daysAgo(1).getTime());
  });

  it('使った時刻を記録し、写真と比べる日時は変えない', async () => {
    const { saved, thumbnailPath } = await placeSavedThumbnail(daysAgo(30));
    await read();
    await vi.waitFor(() => expect(utimes).toHaveBeenCalledOnce());
    await utimes.mock.results[0].value;
    expect(fs.statSync(thumbnailPath).atimeMs).toBeGreaterThan(
      Date.now() - DAY,
    );
    expect(await read()).toBe(saved);
  });

  it('1 日以内に使ったサムネイルには、読むたびに書き込まない', async () => {
    await placeSavedThumbnail(daysAgo(0.5));
    await read();
    await read();
    expect(utimes).not.toHaveBeenCalled();
  });
});
