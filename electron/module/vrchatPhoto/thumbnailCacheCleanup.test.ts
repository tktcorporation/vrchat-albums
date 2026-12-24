import * as fs from 'node:fs';
import * as os from 'node:os';

import * as path from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import {
  cleanupThumbnailCache,
  selectThumbnailCacheFilesToDelete,
  THUMBNAIL_CACHE_LIMITS,
  type ThumbnailCacheEntry,
} from './vrchatPhoto.service';

// 選定と削除の間に起きる再生成を再現するため、stat の直後に差し込める口を用意する
const statHook = vi.hoisted(() => ({
  afterStat: undefined as ((filePath: string) => void) | undefined,
}));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    stat: async (...args: Parameters<typeof actual.stat>) => {
      const result = await actual.stat(...args);
      statHook.afterStat?.(String(args[0]));
      return result;
    },
  };
});

const MB = 1024 * 1024;
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const limits = {
  ...THUMBNAIL_CACHE_LIMITS,
  maxBytes: 100 * MB,
  cleanupThreshold: 0.9,
  targetRatio: 0.5,
};

const entry = (
  name: string,
  sizeMb: number,
  unusedMs: number,
): ThumbnailCacheEntry => ({
  filePath: `/cache/${name}`,
  size: sizeMb * MB,
  mtimeMs: NOW - unusedMs,
  lastUsedMs: NOW - unusedMs,
});

const selectPaths = (entries: readonly ThumbnailCacheEntry[]) =>
  selectThumbnailCacheFilesToDelete(entries, NOW, limits).map(
    (e) => e.filePath,
  );

describe('selectThumbnailCacheFilesToDelete', () => {
  it('閾値未満なら、長く使っていないサムネイルも消さない', () => {
    const entries = [entry('a.webp', 40, HOUR), entry('b.webp', 49, 365 * DAY)];
    expect(selectPaths(entries)).toEqual([]);
  });

  it('取り残された一時ファイルは消し、書き込み中の可能性がある新しい一時ファイルは残す', () => {
    const entries = [
      entry('old.webp.tmp', 1, limits.staleTempFileMs + 1),
      entry('writing.webp.tmp', 1, 1000),
    ];
    expect(selectPaths(entries)).toEqual(['/cache/old.webp.tmp']);
  });

  it('閾値以上なら、長く使っていない順に目標サイズ以下まで消す', () => {
    // 合計 100MB（閾値 90MB 以上）→ 目標 50MB 以下まで
    const entries = [
      entry('newest.webp', 25, 1 * HOUR),
      entry('oldest.webp', 25, 4 * HOUR),
      entry('newer.webp', 25, 2 * HOUR),
      entry('older.webp', 25, 3 * HOUR),
    ];
    expect(selectPaths(entries)).toEqual([
      '/cache/oldest.webp',
      '/cache/older.webp',
    ]);
  });

  it('作ったのが古くても、最近使ったサムネイルは残す', () => {
    const entries = [
      { ...entry('used.webp', 50, HOUR), mtimeMs: NOW - 365 * DAY },
      entry('unused.webp', 50, 30 * DAY),
    ];
    expect(selectPaths(entries)).toEqual(['/cache/unused.webp']);
  });

  it('容量超過の削減でも新しい一時ファイルは消さない', () => {
    const entries = [
      entry('writing.webp.tmp', 60, 1000),
      entry('a.webp', 40, HOUR),
    ];
    expect(selectPaths(entries)).toEqual(['/cache/a.webp']);
  });
});

describe('cleanupThumbnailCache（実ファイルシステム）', () => {
  let tempDir: string;
  let cacheDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'vrchat-albums-thumb-test-'),
    );
    registerHost(
      createTestHost({
        paths: { userData: tempDir, temp: path.join(tempDir, 'temp') },
      }),
    );
    cacheDir = path.join(tempDir, 'thumbnails');
    fs.mkdirSync(cacheDir, { recursive: true });
  });

  afterEach(() => {
    statHook.afterStat = undefined;
    fs.rmSync(tempDir, { recursive: true, force: true });
    registerHost(createTestHost());
  });

  const writeWithAge = (name: string, ageMs: number) => {
    const filePath = path.join(cacheDir, name);
    fs.writeFileSync(filePath, 'x');
    const mtime = new Date(Date.now() - ageMs);
    fs.utimesSync(filePath, mtime, mtime);
  };

  it('取り残された一時ファイルを消し、古いサムネイルは残す', async () => {
    writeWithAge('old.webp', 365 * DAY);
    writeWithAge(
      'stale.webp.tmp',
      THUMBNAIL_CACHE_LIMITS.staleTempFileMs + HOUR,
    );
    writeWithAge('writing.webp.tmp', 0);

    await cleanupThumbnailCache();

    expect(fs.readdirSync(cacheDir).toSorted()).toEqual([
      'old.webp',
      'writing.webp.tmp',
    ]);
  });

  it('選定後に同じパスへ作り直されたファイルは消さない', async () => {
    writeWithAge(
      'stale.webp.tmp',
      THUMBNAIL_CACHE_LIMITS.staleTempFileMs + HOUR,
    );
    const target = path.join(cacheDir, 'stale.webp.tmp');
    let statCount = 0;
    statHook.afterStat = (filePath) => {
      if (filePath !== target) {
        return;
      }
      statCount++;
      // 1 回目は選定時の stat。その後、削除前の再確認までに再生成が割り込んだ状況を作る
      if (statCount === 1) {
        fs.writeFileSync(target, 'regenerated');
      }
    };

    await cleanupThumbnailCache();

    expect(fs.readFileSync(target, 'utf8')).toBe('regenerated');
  });

  it('上限を超えたら、作った順ではなく使っていない順に消す', async () => {
    const writeLarge = (
      name: string,
      savedDaysAgo: number,
      usedDaysAgo: number,
    ) => {
      const filePath = path.join(cacheDir, name);
      fs.writeFileSync(filePath, '');
      fs.truncateSync(filePath, THUMBNAIL_CACHE_LIMITS.maxBytes * 0.46);
      fs.utimesSync(
        filePath,
        new Date(Date.now() - usedDaysAgo * DAY),
        new Date(Date.now() - savedDaysAgo * DAY),
      );
    };
    writeLarge('used.webp', 300, 1);
    writeLarge('unused.webp', 100, 100);

    await cleanupThumbnailCache();

    expect(fs.readdirSync(cacheDir)).toEqual(['used.webp']);
  });

  it('一時ディレクトリに残った古いフォルダを消す', async () => {
    const legacyDir = path.join(tempDir, 'temp', 'vrchat-albums-thumbnails');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'a.webp'), 'x');

    await cleanupThumbnailCache();

    expect(fs.existsSync(legacyDir)).toBe(false);
  });
});
