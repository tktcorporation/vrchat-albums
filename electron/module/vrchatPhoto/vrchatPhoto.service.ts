import * as crypto from 'node:crypto';
import type { Dirent } from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import { Transformer } from '@napi-rs/image';
import * as dateFns from 'date-fns';
import { Cause, Data, Effect, Exit, Option, Result } from 'effect';
import { xxhash128 } from 'hash-wasm';
import PQueue from 'p-queue';
import * as path from 'pathe';
import { match, P } from 'ts-pattern';

import { THUMBNAIL_WIDTH } from '../../constants/thumbnail';
import { getSettingStore, type PhotoFolderScanStates } from '../settingStore';
import {
  type FolderDigest,
  FolderDigestSchema,
  type VRChatPhotoContainingFolderPath,
  VRChatPhotoContainingFolderPathSchema,
} from './../../lib/brandedTypes';
import { getHost } from './../../lib/host';
import { logger } from './../../lib/logger';
import {
  getGlobalMemoryMonitor,
  MEMORY_THRESHOLDS,
  MemoryMonitor,
  PARALLEL_LIMITS,
} from './../../lib/memoryMonitor';
import { initializeSharp, isSharpInitialized } from './../../lib/sharpConfig';
import { readImageDimensionsBatch } from './../../lib/wrappedExifTool';
import * as fs from './../../lib/wrappedFs';
import * as model from './model/vrchatPhotoPath.model';
import {
  type VRChatPhotoDirPath,
  VRChatPhotoDirPathSchema,
} from './valueObjects';

/**
 * VRChat 写真として認識するファイルかどうか判定する
 *
 * 背景: VRChat が生成する .png 写真に加え、
 * World Join 画像（.jpeg）もスキャン対象とする。
 * 3箇所のフィルタで使用される共通関数。
 */
export const isVRChatPhotoFile = (filename: string): boolean =>
  filename.startsWith('VRChat_') &&
  (filename.endsWith('.png') || filename.endsWith('.jpeg'));

const WORLD_JOIN_PHOTO_PREFIX = 'VRChat_';

/**
 * ファイル名にワールドIDと参加日時を含む写真（`VRChat_*_wrld_*`）の候補かどうか判定する
 *
 * 写真ファイル名からワールド参加ログを復元する処理に渡す候補を、フォルダ探索のついでに集めるために使う。
 * ここでは名前の形だけを見て拡張子は問わない。日時やワールドIDとして読めるかは
 * 取り込み側の extractPhotoInfo が判定し、読めない名前はそこで落とす。
 * `_wrld_` は接頭辞の後ろから探す。接頭辞の末尾の `_` と重ねて数えると、
 * `VRChat_wrld_...` のように接頭辞の直後に `wrld_` が続く名前まで候補に入ってしまうため。
 */
const isWorldJoinPhotoFileName = (filename: string): boolean =>
  filename.startsWith(WORLD_JOIN_PHOTO_PREFIX) &&
  filename.includes('_wrld_', WORLD_JOIN_PHOTO_PREFIX.length);

// サムネイルキャッシュの設定
const THUMBNAIL_CACHE_DIR_NAME = 'thumbnails';
/** 一時ディレクトリを保存先にしていた版のフォルダ */
const LEGACY_THUMBNAIL_CACHE_DIR_NAME = 'vrchat-albums-thumbnails';
/** 使った時刻を書き直す間隔。読むたびに書き込みが起きないように、1 日より細かくは記録しない */
const LAST_USED_RESOLUTION_MS = 24 * 60 * 60 * 1000;

/**
 * サムネイルキャッシュの容量制限
 *
 * 合計が上限の `cleanupThreshold` 倍に達したら、長く使っていないものから `targetRatio` 倍まで削る。
 * 作り直しは元の写真を丸ごと読む重い処理なので、古いだけでは消さない。
 * 一度に半分まで削るのは、閾値付近で毎回クリーンアップが走り続けるのを避けるため。
 */
export interface ThumbnailCacheLimits {
  maxBytes: number;
  cleanupThreshold: number;
  targetRatio: number;
  staleTempFileMs: number;
}

export const THUMBNAIL_CACHE_LIMITS: ThumbnailCacheLimits = {
  maxBytes: 500 * 1024 * 1024,
  cleanupThreshold: 0.9,
  targetRatio: 0.5,
  // 書き込み途中の一時ファイルを消すと rename が失敗するため、
  // 一時ファイルはクラッシュ等で取り残されたと判断できる時間を過ぎたものだけ消す
  staleTempFileMs: 60 * 60 * 1000,
};

const TEMP_FILE_SUFFIX = '.tmp';

// 書き込み中のキャッシュキーを追跡（競合防止）
const pendingCacheWrites = new Set<string>();

// キャッシュ書き込み失敗のトラッキング（サイレントエラー防止）
const CACHE_FAILURE_THRESHOLD = 10;
let consecutiveCacheFailures = 0;

/**
 * サムネイルキャッシュディレクトリのパスを取得
 *
 * OS の一時ディレクトリは、しばらく使わないと中身を消されるため使わない。
 * 容量は cleanupThumbnailCache が抑える。
 */
const getThumbnailCacheDir = (): string =>
  path.join(getHost().info.paths.userData, THUMBNAIL_CACHE_DIR_NAME);

const getLegacyThumbnailCacheDir = (): string =>
  path.join(getHost().info.paths.temp, LEGACY_THUMBNAIL_CACHE_DIR_NAME);

/** 一時ディレクトリに残っているサムネイルを消す。どこからも読まれず、容量の上限も効かない */
const removeLegacyCacheDir = async (): Promise<void> => {
  await Effect.runPromise(
    Effect.tryPromise(() =>
      fsPromises.rm(getLegacyThumbnailCacheDir(), {
        recursive: true,
        force: true,
      }),
    ).pipe(Effect.ignore),
  );
};

/**
 * キャッシュキーを生成（ファイルパスとサイズからハッシュを生成）
 *
 * サムネイルの見た目が変わるときは、キーに版を足す。足さないと、前に作ったものを使い続ける。
 * 見分けがつかない変更では足さない。足すと、全員の保存したサムネイルが作り直しになる。
 */
const generateCacheKey = (photoPath: string, width?: number): string => {
  const normalizedPath = path.normalize(photoPath);
  const key = `${normalizedPath}:${width ?? 'original'}`;
  return crypto.createHash('md5').update(key).digest('hex');
};

/**
 * キャッシュディレクトリ初期化エラー
 */
interface CacheDirError {
  type: 'CACHE_DIR_CREATION_FAILED';
  message: string;
  code?: string;
}

/**
 * キャッシュディレクトリを初期化
 *
 * @returns Effect<cacheDir, CacheDirError> - 成功時はディレクトリパス、失敗時はエラー
 */
const ensureCacheDir = (): Effect.Effect<string, CacheDirError> => {
  const cacheDir = getThumbnailCacheDir();
  return Effect.tryPromise({
    try: () => fsPromises.mkdir(cacheDir, { recursive: true }),
    catch: (error): CacheDirError => {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code === 'EEXIST') {
        return {
          type: 'CACHE_DIR_CREATION_FAILED' as const,
          message: 'EEXIST',
          code: 'EEXIST',
        };
      }
      logger.error({
        message: `Failed to create cache directory: ${cacheDir}`,
        stack: error instanceof Error ? error : new Error(String(error)),
      });
      return {
        type: 'CACHE_DIR_CREATION_FAILED' as const,
        message: `Cannot create cache directory: ${cacheDir}`,
        code: nodeError.code,
      };
    },
  }).pipe(
    Effect.map(() => cacheDir),
    Effect.catchIf(
      (error) => error.code === 'EEXIST',
      () => Effect.succeed(cacheDir),
    ),
  );
};

/**
 * キャッシュ読み取り結果の型
 *
 * キャッシュミスと予期しないエラーを区別するための discriminated union
 */
type CacheReadResult =
  | { status: 'hit'; data: Buffer }
  | {
      status: 'miss';
      reason: 'not_found' | 'outdated' | 'broken' | 'cache_dir_unavailable';
    }
  | { status: 'error'; error: Error };

/**
 * キャッシュファイルのstat結果
 */
type CacheStatError =
  | { type: 'NOT_FOUND' }
  | { type: 'IO_ERROR'; error: Error };

/**
 * キャッシュファイルのstatを取得（Effect版）
 */
const statCacheFile = (
  cachePath: string,
): Effect.Effect<
  { stats: Awaited<ReturnType<typeof fsPromises.stat>>; cachePath: string },
  CacheStatError
> =>
  Effect.tryPromise({
    try: () =>
      fsPromises.stat(cachePath).then((stats) => ({ stats, cachePath })),
    catch: (error): CacheStatError => {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code === 'ENOENT') {
        return { type: 'NOT_FOUND' };
      }
      const err = error instanceof Error ? error : new Error(String(error));
      logger.warn({
        message: `Unexpected error reading cached thumbnail stat: ${cachePath}`,
        stack: err,
      });
      return { type: 'IO_ERROR', error: err };
    },
  });

/**
 * キャッシュファイルを読み込み（Effect版）
 */
const readCacheFile = (
  cachePath: string,
): Effect.Effect<Buffer, CacheStatError> =>
  Effect.tryPromise({
    try: () => fsPromises.readFile(cachePath),
    catch: (error): CacheStatError => {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code === 'ENOENT') {
        return { type: 'NOT_FOUND' };
      }
      const err = error instanceof Error ? error : new Error(String(error));
      logger.warn({
        message: `Unexpected error reading cached thumbnail: ${cachePath}`,
        stack: err,
      });
      return { type: 'IO_ERROR', error: err };
    },
  });

/** ファイルの更新日時。読めなければ、無いのか確かめられないのかを返す */
const readMtime = (filePath: string): Promise<number | 'missing' | 'unknown'> =>
  Effect.runPromise(
    Effect.tryPromise({
      try: () => fsPromises.stat(filePath),
      catch: (error) => (error as NodeJS.ErrnoException).code,
    }).pipe(
      Effect.match({
        onSuccess: ({ mtimeMs }) => mtimeMs,
        onFailure: (code) => (code === 'ENOENT' ? 'missing' : 'unknown'),
      }),
    ),
  );

/**
 * 写真を含む写真フォルダが、すべて見えているか。見えなければ、写真が無くても消されたとは言えない。
 *
 * 写真フォルダの中に、別のドライブにつながる写真フォルダを足していることもあるので、含むものをすべて確かめる。
 * 外付けのドライブを外すと、フォルダごと見えなくなるか、空のフォルダだけが残る。
 * 設定から外したフォルダの写真は、戻ってくるのを待つ理由が無いので、見えているものとして扱う。
 */
const isPhotoRootVisible = async (photoPath: string): Promise<boolean> => {
  const roots = [
    getVRChatPhotoDirPath(),
    ...getSettingStore().getVRChatPhotoExtraDirList(),
  ].map(({ value }) => value);
  const containing = roots.filter((dir) => {
    const relative = path.relative(dir, photoPath);
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  });
  const visible = await Promise.all(
    containing.map((dir) =>
      Effect.runPromise(
        Effect.tryPromise(() => fsPromises.readdir(dir)).pipe(
          Effect.match({
            onSuccess: (names) => names.length > 0,
            onFailure: () => false,
          }),
        ),
      ),
    ),
  );
  return visible.every(Boolean);
};

/** 写真が消されたと言い切れるか。写真フォルダが見えない間や、読めない理由が分からないときは false */
const isPhotoDeleted = async (photoPath: string): Promise<boolean> =>
  (await readMtime(photoPath)) === 'missing' &&
  (await isPhotoRootVisible(photoPath));

/** ミリ秒未満の切り捨てやファイルシステムの丸めで、同じ時刻がこの範囲でずれる */
const MTIME_TOLERANCE_MS = 2;

/**
 * 保存したサムネイルが、今の写真から作ったものか。
 *
 * サムネイルの更新日時には、元の写真の更新日時を入れてある。前後ではなく一致で比べるので、
 * 古い日付のファイルに差し替えられても分かる。
 * 写真を確かめられない間は、保存したものを使う。
 */
const isThumbnailUsable = async (
  photoPath: string,
  thumbnailMtimeMs: number,
): Promise<boolean> => {
  const photoMtime = await readMtime(photoPath);
  if (photoMtime === 'missing') {
    // 写真が消されていれば読み込みを失敗させ、一覧から外す処理につなげる
    return !(await isPhotoRootVisible(photoPath));
  }
  return (
    photoMtime === 'unknown' ||
    Math.abs(photoMtime - thumbnailMtimeMs) < MTIME_TOLERANCE_MS
  );
};

const WEBP_HEADER_BYTES = 12;

/**
 * WebP として最後まで書かれているか。
 * 書き込み中に電源が落ちると、空や途中までのファイルが残り、読むたびに空の写真を返すことになる。
 */
const isCompleteWebp = (data: Buffer): boolean =>
  data.length > WEBP_HEADER_BYTES &&
  data.toString('latin1', 0, 4) === 'RIFF' &&
  data.toString('latin1', 8, 12) === 'WEBP' &&
  data.readUInt32LE(4) + 8 <= data.length;

/**
 * サムネイルを使った時刻を記録する。容量の上限を超えたときに、使っていないものから消すため。
 *
 * 読み取りで atime を更新しない環境があるので、明示的に書く。
 * mtime は元の写真と比べるので変えない。
 */
const recordThumbnailUse = async (
  cachePath: string,
  { atimeMs, mtimeMs }: { atimeMs: number; mtimeMs: number },
): Promise<void> => {
  const now = Date.now();
  if (now - atimeMs < LAST_USED_RESOLUTION_MS) {
    return;
  }
  await Effect.runPromise(
    Effect.tryPromise(() =>
      fsPromises.utimes(cachePath, new Date(now), new Date(mtimeMs)),
    ).pipe(
      Effect.catch((error) =>
        Effect.sync(() =>
          logger.debug({
            message: `Failed to record thumbnail use: ${cachePath}`,
            stack: error,
          }),
        ),
      ),
    ),
  );
};

/**
 * キャッシュからサムネイルを取得
 *
 * @param cacheKey キャッシュキー（generateCacheKeyで生成）
 * @param photoPath 元の写真。書き換えられたり消えたりしていれば、キャッシュを使わない
 * @returns 構造化された結果（hit/miss/error を区別可能）
 *
 * ## 戻り値の例
 * - { status: 'hit', data: Buffer } - キャッシュヒット
 * - { status: 'miss', reason: 'not_found' } - キャッシュファイルなし
 * - { status: 'miss', reason: 'outdated' } - 元の写真が後から書き換えられたか、無くなった
 * - { status: 'miss', reason: 'broken' } - 書き込みが途中で切れている
 * - { status: 'error', error: Error } - 予期しないエラー（権限、I/O等）
 */
const getCachedThumbnail = async (
  cacheKey: string,
  photoPath: string,
): Promise<CacheReadResult> => {
  const cacheDirResult = await Effect.runPromise(
    Effect.result(ensureCacheDir()),
  );
  if (cacheDirResult._tag === 'Failure') {
    // キャッシュディレクトリが利用不可の場合
    logger.debug({
      message: 'Cache directory unavailable, skipping cache lookup',
      stack: new Error(cacheDirResult.failure.message),
    });
    return { status: 'miss', reason: 'cache_dir_unavailable' };
  }

  const cachePath = path.join(cacheDirResult.success, `${cacheKey}.webp`);

  // キャッシュファイルのstatを取得
  const statResult = await Effect.runPromise(
    Effect.result(statCacheFile(cachePath)),
  );
  if (statResult._tag === 'Failure') {
    return match(statResult.failure)
      .with({ type: 'NOT_FOUND' }, () => ({
        status: 'miss' as const,
        reason: 'not_found' as const,
      }))
      .with({ type: 'IO_ERROR' }, ({ error }) => ({
        status: 'error' as const,
        error,
      }))
      .exhaustive();
  }

  const { stats } = statResult.success;
  const mtimeMs = Number(stats.mtimeMs);
  if (!(await isThumbnailUsable(photoPath, mtimeMs))) {
    return { status: 'miss', reason: 'outdated' };
  }

  // キャッシュファイルを読み込み
  const readResult = await Effect.runPromise(
    Effect.result(readCacheFile(cachePath)),
  );
  if (readResult._tag === 'Failure') {
    return match(readResult.failure)
      .with({ type: 'NOT_FOUND' }, () => ({
        status: 'miss' as const,
        reason: 'not_found' as const,
      }))
      .with({ type: 'IO_ERROR' }, ({ error: err }) => ({
        status: 'error' as const,
        error: err,
      }))
      .exhaustive();
  }

  if (!isCompleteWebp(readResult.success)) {
    return { status: 'miss', reason: 'broken' };
  }

  // 応答を遅らせないように、記録は待たない
  void recordThumbnailUse(cachePath, {
    atimeMs: Number(stats.atimeMs),
    mtimeMs,
  });
  return { status: 'hit' as const, data: readResult.success };
};

/**
 * サムネイルをキャッシュに保存（アトミック書き込み + 競合防止）
 *
 * 複数の同時リクエストが同一キーに書き込もうとした場合:
 * - 最初のリクエストのみが書き込みを実行
 * - 後続のリクエストは早期リターン（既に書き込み中のため）
 *
 * 更新日時には元の写真の更新日時を入れ、次に使うときに比べられるようにする。
 *
 * アトミック書き込み:
 * - 一時ファイル (.tmp) に書き込み
 * - rename で本来のパスに移動
 * - これにより書き込み途中のファイルが読まれることを防止
 */
const saveThumbnailToCache = async (
  cacheKey: string,
  buffer: Buffer,
  photoMtimeMs: number,
): Promise<void> => {
  // 既に書き込み中の場合はスキップ
  if (pendingCacheWrites.has(cacheKey)) {
    return;
  }
  pendingCacheWrites.add(cacheKey);

  const program = Effect.gen(function* () {
    const cacheDirResult = yield* Effect.result(ensureCacheDir());
    if (cacheDirResult._tag === 'Failure') {
      // キャッシュディレクトリが利用不可の場合は書き込みをスキップ
      logger.debug({
        message: 'Cache directory unavailable, skipping cache write',
        stack: new Error(cacheDirResult.failure.message),
      });
      return;
    }

    const cachePath = path.join(cacheDirResult.success, `${cacheKey}.webp`);
    const tempPath = `${cachePath}${TEMP_FILE_SUFFIX}`;

    // アトミック書き込み: tmp -> rename
    yield* Effect.tryPromise({
      try: async () => {
        await fsPromises.writeFile(tempPath, buffer);
        // 数値で渡すと、1970 年より前の日時が現在の時刻に置き換わる
        await fsPromises.utimes(tempPath, new Date(), new Date(photoMtimeMs));
        await fsPromises.rename(tempPath, cachePath);
      },
      catch: (error) => error,
    }).pipe(
      Effect.tap(() => {
        // 書き込み成功: 連続失敗カウンターをリセット
        consecutiveCacheFailures = 0;
        return Effect.void;
      }),
      Effect.catch((error) => {
        // 失敗カウントをインクリメント
        consecutiveCacheFailures++;

        logger.error({
          message: `Failed to save thumbnail to cache: ${cacheKey}`,
          stack: error instanceof Error ? error : new Error(String(error)),
        });

        // 連続失敗が閾値を超えた場合、ユーザーに通知できるレベルで警告
        if (consecutiveCacheFailures >= CACHE_FAILURE_THRESHOLD) {
          logger.warn({
            message: `Thumbnail cache has failed ${consecutiveCacheFailures} times consecutively. Cache may be unavailable (disk full, permission issues, etc.)`,
            details: {
              consecutiveFailures: consecutiveCacheFailures,
              lastError: error instanceof Error ? error.message : String(error),
            },
          });
          // リセットしてログスパムを防ぐ
          consecutiveCacheFailures = 0;
        }
        return Effect.void;
      }),
    );
  }).pipe(
    // pendingCacheWrites のクリーンアップは成功・失敗問わず必ず実行
    Effect.ensuring(
      Effect.sync(() => {
        pendingCacheWrites.delete(cacheKey);
      }),
    ),
  );

  await Effect.runPromise(program);
};

/**
 * キャッシュファイルのstat取得（クリーンアップ用）
 * ENOENT はレースコンディションで予期されるため、null を返す
 */
type CacheFileStatResult = {
  filePath: string;
  size: number;
  lastUsedMs: number;
} | null;

const statCacheFileForCleanup = (
  filePath: string,
): Effect.Effect<CacheFileStatResult> =>
  Effect.promise(() =>
    fsPromises
      .stat(filePath)
      .then((stats): CacheFileStatResult => ({
        filePath,
        size: Number(stats.size),
        lastUsedMs: Number(stats.atimeMs),
      }))
      .catch((error): null => {
        const nodeError = error as NodeJS.ErrnoException;
        // ENOENT はレースコンディション（ファイル削除）で予期される → null
        if (nodeError.code === 'ENOENT') {
          return null;
        }
        // その他のエラー（権限、I/O）はログ出力して null を返す
        // キャッシュクリーンアップは失敗しても致命的ではない
        logger.debug({
          message: `Failed to stat cache file: ${filePath}`,
          stack: error instanceof Error ? error : new Error(String(error)),
        });
        return null;
      }),
  );

/**
 * キャッシュファイル削除（クリーンアップ用）
 * 削除失敗は警告ログを出力して継続（致命的ではない）
 */
const unlinkCacheFile = (filePath: string): Effect.Effect<boolean> =>
  Effect.promise(() =>
    fsPromises
      .unlink(filePath)
      .then(() => true)
      .catch((error): false => {
        // 削除失敗をログ出力（処理は継続）
        logger.warn({
          message: `Failed to delete cache file during cleanup: ${filePath}`,
          stack: error instanceof Error ? error : new Error(String(error)),
        });
        return false;
      }),
  );

/**
 * キャッシュディレクトリの読み取りエラー
 */
type CacheReaddirError =
  | { type: 'PERMISSION_DENIED'; message: string }
  | { type: 'IO_ERROR'; message: string };

/**
 * キャッシュディレクトリを読み取る
 */
const readCacheDir = (
  cacheDir: string,
): Effect.Effect<string[], CacheReaddirError> =>
  Effect.tryPromise({
    try: () => fsPromises.readdir(cacheDir),
    catch: (error): CacheReaddirError => {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code === 'EACCES' || nodeError.code === 'EPERM') {
        return {
          type: 'PERMISSION_DENIED',
          message: `Permission denied reading cache directory: ${cacheDir}`,
        };
      }
      return {
        type: 'IO_ERROR',
        message: `Failed to read cache directory: ${nodeError.message}`,
      };
    },
  });

/**
 * クリーンアップ判定に使うキャッシュファイルの情報
 */
export interface ThumbnailCacheEntry {
  filePath: string;
  size: number;
  /** 最後に使った時刻。まだ使っていなければ書き込んだ時刻 */
  lastUsedMs: number;
}

/**
 * 削除すべきキャッシュファイルを選ぶ（副作用なし）
 *
 * 1. 取り残された一時ファイルを消す。書き込み中の可能性がある新しい一時ファイルは残す
 * 2. 残りの合計が閾値以上なら、長く使っていない順に目標サイズまで消す
 */
export const selectThumbnailCacheFilesToDelete = (
  entries: readonly ThumbnailCacheEntry[],
  nowMs: number,
  limits: ThumbnailCacheLimits = THUMBNAIL_CACHE_LIMITS,
): ThumbnailCacheEntry[] => {
  const isTempFile = (entry: ThumbnailCacheEntry) =>
    entry.filePath.endsWith(TEMP_FILE_SUFFIX);
  const isAbandoned = (entry: ThumbnailCacheEntry) =>
    isTempFile(entry) && nowMs - entry.lastUsedMs > limits.staleTempFileMs;

  const abandoned = entries.filter(isAbandoned);
  const kept = entries.filter((entry) => !isAbandoned(entry));

  let keptBytes = kept.reduce((sum, entry) => sum + entry.size, 0);
  if (keptBytes < limits.maxBytes * limits.cleanupThreshold) {
    return abandoned;
  }

  const targetBytes = limits.maxBytes * limits.targetRatio;
  const evicted: ThumbnailCacheEntry[] = [];
  for (const entry of kept
    .filter((e) => !isTempFile(e))
    .toSorted((a, b) => a.lastUsedMs - b.lastUsedMs)) {
    if (keptBytes <= targetBytes) {
      break;
    }
    evicted.push(entry);
    keptBytes -= entry.size;
  }

  return [...abandoned, ...evicted];
};

/**
 * サムネイルキャッシュを容量制限に従って削減する
 *
 * 失敗はログに残して終える（キャッシュは再生成できるため、アプリを止める理由にならない）。
 */
export const cleanupThumbnailCache = async (): Promise<void> => {
  const cacheDirResult = await Effect.runPromise(
    Effect.result(ensureCacheDir()),
  );
  if (cacheDirResult._tag === 'Failure') {
    // キャッシュディレクトリが利用不可の場合はクリーンアップをスキップ
    logger.debug({
      message: 'Cache directory unavailable, skipping cleanup',
      stack: new Error(cacheDirResult.failure.message),
    });
    return;
  }
  const cacheDir = cacheDirResult.success;
  await removeLegacyCacheDir();

  const filesResult = await Effect.runPromise(
    Effect.result(readCacheDir(cacheDir)),
  );
  if (filesResult._tag === 'Failure') {
    logger.error({
      message: 'Failed to cleanup thumbnail cache',
      stack: new Error(filesResult.failure.message),
    });
    return;
  }

  const fileStats = await Promise.all(
    filesResult.success.map((file) =>
      Effect.runPromise(statCacheFileForCleanup(path.join(cacheDir, file))),
    ),
  );
  const entries = fileStats
    .filter((f): f is NonNullable<CacheFileStatResult> => f !== null)
    .map((f): ThumbnailCacheEntry => ({
      filePath: f.filePath,
      size: f.size,
      lastUsedMs: f.lastUsedMs,
    }));

  const toDelete = selectThumbnailCacheFilesToDelete(entries, Date.now());
  if (toDelete.length === 0) {
    return;
  }

  let freedBytes = 0;
  let deletedCount = 0;
  let skippedCount = 0;
  for (const selected of toDelete) {
    // 選定から削除までの間に、作り直されたり使われたりしたファイルは残す
    const current = await Effect.runPromise(
      statCacheFileForCleanup(selected.filePath),
    );
    if (current === null) {
      continue;
    }
    if (current.lastUsedMs !== selected.lastUsedMs) {
      skippedCount++;
      continue;
    }
    const deleted = await Effect.runPromise(unlinkCacheFile(selected.filePath));
    if (deleted) {
      deletedCount++;
      freedBytes += current.size;
    }
  }

  logger.info(
    `Thumbnail cache cleanup completed. Deleted ${deletedCount}/${toDelete.length} files (skipped ${skippedCount} in use), freed ${(freedBytes / 1024 / 1024).toFixed(2)}MB`,
  );
};

/**
 * VRChat の写真が保存されている場所のデフォルト値を取得する
 */
const getDefaultVRChatPhotoDir = (): VRChatPhotoDirPath => {
  let logFilesDir: string;

  if (process.platform === 'win32' && process.env.USERPROFILE) {
    // pictures は OS が決めるフルパス (例: C:\Users\xxx\Pictures)。
    // ピクチャフォルダを別ドライブへ移したユーザーにも追従する
    logFilesDir = path.join(getHost().info.paths.pictures, 'VRChat');
  } else {
    logFilesDir = path.join(process.env.HOME ?? '', 'Pictures', 'VRChat');
  }

  return VRChatPhotoDirPathSchema.parse(logFilesDir);
};

/**
 * VRChat の写真が保存されている場所を指定、保存する
 */
export const setVRChatPhotoDirPathToSettingStore = (
  photoDir: VRChatPhotoDirPath,
) => {
  const settingStore = getSettingStore();
  settingStore.setVRChatPhotoDir(photoDir.value);
};

/**
 * VRChat の写真の保存場所を取得する（デフォルトフォールバック付き）
 *
 * ユーザーが明示的に設定していない場合は ~/Pictures/VRChat をデフォルトとして返す。
 * settingStore.getVRChatPhotoDir() と異なり、常に有効なパスを返すことが保証される。
 * 写真ディレクトリが必要な箇所では、settingStore を直接使わずこの関数を使うこと。
 */
export const getVRChatPhotoDirPath = (): VRChatPhotoDirPath => {
  // 写真の保存箇所を取得
  const photoDir = getDefaultVRChatPhotoDir();

  // 保存箇所が設定されている場合はそれを返す
  const settingStore = getSettingStore();
  const storedPhotoDir = settingStore.getVRChatPhotoDir();
  if (storedPhotoDir) {
    return VRChatPhotoDirPathSchema.parse(storedPhotoDir);
  }

  return photoDir;
};

// バッチサイズ定数
const PHOTO_METADATA_BATCH_SIZE = 100; // メタデータ取得用（画像処理は重いため小さく）

/**
 * フォルダハッシュ計算エラー
 */
type FolderDigestError =
  | { type: 'FOLDER_NOT_FOUND'; folderPath: string }
  | { type: 'PERMISSION_DENIED'; folderPath: string };

/**
 * フォルダ内のVRChatファイル一覧からダイジェスト（ハッシュ）を計算
 * hash-wasmのxxhash128を使用してファイル名リストからハッシュを生成
 *
 * 注意: xxhash128は32文字のhexを出力し、既存のFolderDigestSchema（MD5形式）と互換
 *
 * @param folderPath VRChat写真を含むフォルダのパス
 * @returns Effect<FolderDigest, FolderDigestError>
 *          - 成功時: FolderDigest（xxhash128ハッシュ値、32文字hex）
 *          - FOLDER_NOT_FOUND: スキャン中にフォルダが削除された（想定内）
 *          - PERMISSION_DENIED: 権限エラー（ユーザーに通知すべき）
 * @throws 予期しないエラー（EMFILE等）はSentry送信対象として再スロー
 */
const computeFolderDigest = (
  folderPath: VRChatPhotoContainingFolderPath,
): Effect.Effect<FolderDigest, FolderDigestError> =>
  Effect.gen(function* () {
    const files = yield* Effect.tryPromise({
      try: () => fsPromises.readdir(folderPath as string),
      catch: (error): FolderDigestError => {
        const nodeError = error as NodeJS.ErrnoException;
        return match(nodeError.code)
          .with('ENOENT', () => {
            logger.debug(`Folder not found during hash: ${folderPath}`);
            return {
              type: 'FOLDER_NOT_FOUND' as const,
              folderPath: folderPath as string,
            };
          })
          .with(P.union('EACCES', 'EPERM'), () => {
            logger.warn({
              message: `Permission denied reading folder: ${folderPath}`,
              stack: error instanceof Error ? error : new Error(String(error)),
            });
            return {
              type: 'PERMISSION_DENIED' as const,
              folderPath: folderPath as string,
            };
          })
          .otherwise(() => {
            // 想定外エラー → Sentry送信のため再スロー
            throw error;
          });
      },
    });

    // VRChat写真ファイルのみをフィルタリングしてソート
    const pngFiles = files.filter((f) => isVRChatPhotoFile(f)).toSorted();

    // ファイル名リストをハッシュ化（ファイル内容は読まない）
    const hash = yield* Effect.tryPromise({
      try: () => xxhash128(pngFiles.join('\n')),
      catch: (error) => {
        // hash-wasmの内部エラーは想定外 → Sentry送信のため再スロー
        throw error;
      },
    });

    return yield* Effect.try({
      try: () => FolderDigestSchema.parse(hash),
      catch: (error): FolderDigestError => {
        // xxhash128が予期しないハッシュ形式を返した場合
        // これはライブラリのバグまたは破壊的変更を示すため、Sentryに送信
        logger.error({
          message: 'Invalid hash format from hash-wasm library',
          stack: error instanceof Error ? error : new Error(String(error)),
          details: { hash, folderPath: folderPath as string },
        });
        throw error;
      },
    });
  });

/**
 * getPhotoFolders の探索結果
 */
interface PhotoFolderScanResult {
  /** VRChat写真を含むフォルダ */
  folders: VRChatPhotoContainingFolderPath[];
  /** 探索した全ディレクトリにある、ファイル名にワールドIDを含む写真の候補（isWorldJoinPhotoFileName）の絶対パス */
  worldJoinPhotoPaths: string[];
}

/**
 * VRChat写真を含むフォルダを全て探索（再帰的）
 * ユーザーが独自のフォルダ分けをしている場合にも対応
 *
 * 全ディレクトリの全エントリを読むので、ファイル名にワールドIDを含む写真の候補もここで集める。
 * 写真フォルダを丸ごと辿る処理を 1 回で済ませ、ワールド参加ログの取り込みが同じ木をもう一度辿らないようにするため。
 * 候補はフォルダのダイジェストやファイルの mtime に関係なく全件集める。取り込み側は、
 * 走査済みのフォルダへ古い mtime のまま後からコピーされた写真も受け取る必要があるため。
 *
 * ドット始まりのディレクトリにも入り、シンボリックリンク（Windows のジャンクションを含む）は
 * ディレクトリもファイルも対象にしない。どちらも写真の登録対象を探す範囲と揃え、
 * アプリに表示されない写真をワールド参加ログにだけ取り込むことがないようにするため。
 *
 * @param basePath ユーザー設定のベースディレクトリ
 * @param onTopLevelListed 進捗表示用。ベースディレクトリ直下のサブディレクトリ数が分かったときに
 *        (0, 総数) で、直下のサブディレクトリ 1 つの配下を探索し終えるたびに (探索済み数, 総数) で呼ばれる。
 *        VRChat の写真ディレクトリは直下に月ごとのフォルダを持つため、直下の単位で数えると
 *        探索の進み具合をほぼ均等な刻みで示せる。ベースディレクトリを読めなければ呼ばれない
 * @returns VRChat写真を含むフォルダパス（ブランド型）と、ワールドIDを含む写真の候補のパス
 */
const getPhotoFolders = async (
  basePath: VRChatPhotoDirPath,
  onTopLevelListed?: (listed: number, total: number) => void,
): Promise<PhotoFolderScanResult> => {
  const photoFolders: string[] = [];
  const worldJoinPhotoPaths: string[] = [];

  const scanDir = async (
    dirPath: string,
    onSubDirListed?: (listed: number, total: number) => void,
  ): Promise<void> => {
    let entries: Dirent[];
    // effect-lint-allow-try-catch: ts-patternでエラー分類し予期しないエラーを再スロー
    try {
      entries = await fsPromises.readdir(dirPath, { withFileTypes: true });
    } catch (error) {
      const nodeError = error as NodeJS.ErrnoException;
      // エラーを分類して適切に処理
      match(nodeError.code)
        .with('ENOENT', () => {
          // ディレクトリが存在しない（スキャン中に削除された等）→ 想定内
          logger.debug(`Directory not found: ${dirPath}`);
        })
        .with(P.union('EACCES', 'EPERM'), () => {
          // 権限エラー → ユーザーに通知すべき警告
          logger.warn({
            message: `Permission denied reading directory: ${dirPath}. Check folder permissions.`,
            stack: error instanceof Error ? error : new Error(String(error)),
          });
        })
        .otherwise(() => {
          // 想定外エラー → Sentry送信のため再スロー
          throw error;
        });
      return;
    }

    // VRChat写真があるかチェック
    const hasVRChatPhotos = entries.some(
      (e) => e.isFile() && isVRChatPhotoFile(e.name),
    );

    // Simple boolean check → if文が適切（CLAUDE.md例外）
    if (hasVRChatPhotos) {
      photoFolders.push(dirPath);
    }

    for (const entry of entries) {
      if (entry.isFile() && isWorldJoinPhotoFileName(entry.name)) {
        worldJoinPhotoPaths.push(path.join(dirPath, entry.name));
      }
    }

    // サブディレクトリを再帰探索
    const subDirs = entries.filter((entry) => entry.isDirectory());
    onSubDirListed?.(0, subDirs.length);
    for (const [index, entry] of subDirs.entries()) {
      await scanDir(path.join(dirPath, entry.name));
      onSubDirListed?.(index + 1, subDirs.length);
    }
  };

  await scanDir(basePath.value, onTopLevelListed);
  return {
    // 発見したフォルダパスをブランド型に変換
    folders: photoFolders.map((p) =>
      VRChatPhotoContainingFolderPathSchema.parse(p),
    ),
    worldJoinPhotoPaths,
  };
};

/**
 * Stage 1: フォルダダイジェストチェック
 * 変更があったフォルダとそのファイル一覧を返す
 */
interface ChangedFolder {
  folderPath: VRChatPhotoContainingFolderPath;
  fileNames: string[];
  currentDigest: FolderDigest;
}

/**
 * スキップされたフォルダの統計情報
 */
interface SkipStatistics {
  digestErrors: {
    folderNotFound: number;
    permissionDenied: number;
  };
  readdirErrors: {
    folderNotFound: number;
    permissionDenied: number;
  };
  statErrors: {
    fileNotFound: number;
    permissionDenied: number;
  };
}

/**
 * Stage 1: 1 フォルダのダイジェストを前回の走査結果と比べ、変更があればファイル一覧を添えて返す。
 * 変更が無いとき、またはダイジェスト計算・一覧取得が想定内のエラーで失敗したときは null を返す
 * （失敗は skipStats に数える）。
 * フォルダ単位で呼ぶのは、呼び出し側が 1 フォルダ走査するたびに進捗を報告できるようにするため。
 */
const getChangedFolder = async (
  folderPath: VRChatPhotoContainingFolderPath,
  savedStates: PhotoFolderScanStates,
  skipStats: SkipStatistics,
): Promise<ChangedFolder | null> => {
  // hash-wasm でダイジェスト計算（エラー時はスキップ）
  const digestResult = await Effect.runPromise(
    Effect.result(computeFolderDigest(folderPath)),
  );

  if (digestResult._tag === 'Failure') {
    // FOLDER_NOT_FOUND/PERMISSION_DENIED はログ済み、統計を記録してスキップ
    match(digestResult.failure.type)
      .with('FOLDER_NOT_FOUND', () => {
        skipStats.digestErrors.folderNotFound++;
      })
      .with('PERMISSION_DENIED', () => {
        skipStats.digestErrors.permissionDenied++;
      })
      .exhaustive();
    return null;
  }

  const currentDigest = digestResult.success;

  // ブランド型から生のstring値を取得して比較（オブジェクトキーアクセス用）
  const savedState = savedStates[folderPath as string];

  // デバッグ: savedState lookup 結果
  logger.debug(
    `[DigestCheck] folder=${folderPath}, savedStateExists=${Boolean(savedState)}, savedDigest=${savedState?.digest ?? 'none'}, currentDigest=${currentDigest}`,
  );

  // ダイジェストが一致すればスキップ（FolderDigest同士は直接比較可能）
  if (savedState && savedState.digest === currentDigest) {
    logger.debug(`[DigestCheck] MATCH - skipping folder: ${folderPath}`);
    return null;
  }
  logger.debug(
    `[DigestCheck] MISMATCH - folder will be processed: ${folderPath}`,
  );

  // 変更があったフォルダのファイル一覧を取得（エラー時はスキップ）
  const fileNamesResult = await Effect.runPromise(
    Effect.result(
      Effect.tryPromise({
        try: () => fsPromises.readdir(folderPath as string),
        catch: (error): { type: 'READDIR_ERROR'; code: string | undefined } => {
          const nodeError = error as NodeJS.ErrnoException;
          return match(nodeError.code)
            .with('ENOENT', () => {
              logger.debug(`Folder deleted during scan: ${folderPath}`);
              return {
                type: 'READDIR_ERROR' as const,
                code: nodeError.code,
              };
            })
            .with(P.union('EACCES', 'EPERM'), () => {
              logger.warn({
                message: `Permission denied reading folder: ${folderPath}`,
                stack:
                  error instanceof Error ? error : new Error(String(error)),
              });
              return {
                type: 'READDIR_ERROR' as const,
                code: nodeError.code,
              };
            })
            .otherwise(() => {
              // 想定外エラー → Sentry送信のため再スロー
              throw error;
            });
        },
      }),
    ),
  );

  if (fileNamesResult._tag === 'Failure') {
    // 統計を記録してスキップ
    match(fileNamesResult.failure.code)
      .with('ENOENT', () => {
        skipStats.readdirErrors.folderNotFound++;
      })
      .with(P.union('EACCES', 'EPERM'), () => {
        skipStats.readdirErrors.permissionDenied++;
      })
      .otherwise((code) => {
        // 上記のreaddirエラーマッパーで想定外エラーはre-throwされるため、
        // このブランチは到達不能のはず。到達した場合は調査が必要
        logger.warn({
          message: 'Unexpected readdir error code reached statistics tracking',
          details: { code },
        });
      });
    return null;
  }

  const fileNames = fileNamesResult.success;

  logger.debug(
    `Folder changed: ${folderPath} (saved: ${savedState?.digest ?? 'none'}, current: ${currentDigest})`,
  );
  return { folderPath, fileNames, currentDigest };
};

/**
 * filterNewFilesByMtime の戻り値
 */
interface FilterMtimeResult {
  newFiles: string[];
  /** 前回のスキャンより古いファイル */
  olderFiles: string[];
  statErrors: {
    fileNotFound: number;
    permissionDenied: number;
  };
}

/**
 * Stage 2: ファイルmtimeチェック
 * 変更フォルダ内のファイルをmtimeでフィルタし、新規/更新ファイルのパスを返す
 */
const filterNewFilesByMtime = async (
  changedFolder: ChangedFolder,
  lastScannedAt: Date | null,
): Promise<FilterMtimeResult> => {
  const { folderPath, fileNames } = changedFolder;
  // ブランド型をstringにキャストしてpath.joinに渡す
  const folderPathStr = folderPath as string;
  const newFiles: string[] = [];
  const olderFiles: string[] = [];
  const statErrors = { fileNotFound: 0, permissionDenied: 0 };

  for (const fileName of fileNames) {
    // VRChat写真のみ対象
    if (!isVRChatPhotoFile(fileName)) {
      continue;
    }

    const filePath = path.join(folderPathStr, fileName);

    // 前回スキャン日時がなければ全件対象
    if (!lastScannedAt) {
      newFiles.push(filePath);
      continue;
    }

    // ファイルのmtimeを取得
    const statsResult = await Effect.runPromise(
      Effect.result(
        Effect.tryPromise({
          try: () => fsPromises.stat(filePath),
          catch: (
            error,
          ): {
            type: 'FILE_NOT_FOUND' | 'PERMISSION_DENIED';
            message: string;
          } => {
            const nodeError = error as NodeJS.ErrnoException;
            return match(nodeError.code)
              .with('ENOENT', () => {
                // スキャン中にファイルが削除された → 想定内
                logger.debug(
                  `File not found (deleted during scan): ${filePath}`,
                );
                return {
                  type: 'FILE_NOT_FOUND' as const,
                  message: 'File not found',
                };
              })
              .with(P.union('EACCES', 'EPERM'), () => {
                // 権限エラー → ユーザーに通知すべき
                logger.warn({
                  message: `Permission denied accessing file: ${filePath}`,
                  stack:
                    error instanceof Error ? error : new Error(String(error)),
                });
                return {
                  type: 'PERMISSION_DENIED' as const,
                  message: nodeError.message ?? 'Permission denied',
                };
              })
              .otherwise(() => {
                // 想定外エラー → Sentry送信のため再スロー
                throw error;
              });
          },
        }),
      ),
    );

    if (statsResult._tag === 'Failure') {
      // エラー種別に応じて統計を更新
      match(statsResult.failure.type)
        .with('FILE_NOT_FOUND', () => {
          statErrors.fileNotFound++;
        })
        .with('PERMISSION_DENIED', () => {
          statErrors.permissionDenied++;
        })
        .exhaustive();
      continue;
    }

    // mtime > lastScannedAt なら新規/更新ファイル
    if (statsResult.success.mtime > lastScannedAt) {
      newFiles.push(filePath);
    } else {
      olderFiles.push(filePath);
    }
  }

  return { newFiles, olderFiles, statErrors };
};

/**
 * 写真情報のバッチを処理する
 *
 * 背景: Rust ネイティブモジュール (exif-native) でファイルの先頭バイトだけを
 * 部分読み込みし、Rayon でスレッドプール並列化することで高速に width/height を取得する。
 * 従来は @napi-rs/image の Transformer でファイル全体をデコードしていたが、
 * 画像サイズだけなら PNG の IHDR (24B) / JPEG の SOF マーカーで十分。
 */
async function processPhotoBatch(
  photoPaths: string[],
): Promise<
  { photoPath: string; takenAt: Date; width: number; height: number }[]
> {
  // Step 1: ファイル名から takenAt をパース（I/O なし）
  const pathsWithDates: { photoPath: string; takenAt: Date }[] = [];
  for (const photoPath of photoPaths) {
    const matchResult = photoPath.match(
      /VRChat_(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.\d{3})/,
    );
    if (!matchResult) {
      logger.debug({
        message: 'Photo filename did not match expected pattern, skipping',
        details: { photoPath },
      });
      continue;
    }
    const takenAt = dateFns.parse(
      matchResult[1],
      'yyyy-MM-dd_HH-mm-ss.SSS',
      new Date(),
    );
    pathsWithDates.push({ photoPath, takenAt });
  }

  if (pathsWithDates.length === 0) {
    return [];
  }

  // Step 2: Rust バッチで画像サイズ取得（rayon 並列、先頭バイトのみ読み込み）
  // AsyncTask で libuv スレッドプール上で実行するため、メインスレッドをブロックしない。
  const dimensions = await readImageDimensionsBatch(
    pathsWithDates.map((p) => p.photoPath),
  );

  // Step 3: 結合（null はデフォルトサイズでフォールバック）
  // 背景: ファイル未検出・権限エラー・破損ヘッダー等で null が返る場合でも、
  // 写真の存在自体はインデックスに残す。サイズが不明な場合は VRChat のデフォルト解像度を使用。
  // DB に写真が登録されないとギャラリーに表示されなくなるため、スキップより保存を優先。
  const DEFAULT_WIDTH = 1920;
  const DEFAULT_HEIGHT = 1080;

  const results: {
    photoPath: string;
    takenAt: Date;
    width: number;
    height: number;
  }[] = [];
  for (let i = 0; i < pathsWithDates.length; i++) {
    const dim = dimensions[i];
    if (dim === null || dim === undefined) {
      logger.debug({
        message:
          'Failed to read image dimensions, using default size for indexing',
        details: {
          photoPath: pathsWithDates[i].photoPath,
          defaultWidth: DEFAULT_WIDTH,
          defaultHeight: DEFAULT_HEIGHT,
        },
      });
    }
    results.push({
      photoPath: pathsWithDates[i].photoPath,
      takenAt: pathsWithDates[i].takenAt,
      width: dim?.width ?? DEFAULT_WIDTH,
      height: dim?.height ?? DEFAULT_HEIGHT,
    });
  }

  return results;
}

/**
 * 写真インデックス作成の進捗。
 *
 * - `list`: Stage 1〜2 の前に、VRChat 写真を含むフォルダを全ディレクトリ分再帰的に探す。
 *   フォルダの総数はこの段階が終わるまで分からないため、ディレクトリと直下のサブディレクトリの単位で進捗を示す
 * - `scan`: Stage 1〜2（フォルダのダイジェスト比較と、変更フォルダ内のファイルの mtime 確認）。
 *   登録対象の総数はこの段階が終わるまで分からないため、走査したフォルダ数で進捗を示す
 * - `register`: Stage 3（画像サイズの読み取りと DB 登録）。登録対象の新規ファイル数で進捗を示す
 *
 * `list`・`scan`・`register` の順に届き、`register` は登録対象が 1 件以上あるときだけ届く。
 */
export type PhotoIndexProgress =
  | {
      phase: 'list';
      /** 一覧を取り終えたディレクトリ数（メインと追加ディレクトリを合わせて数える） */
      dirsListed: number;
      /** 一覧を取るディレクトリの総数 */
      dirCount: number;
      /** 一覧を取っている途中のディレクトリで、直下のサブディレクトリを探索し終えた数。途中のディレクトリが無ければ 0 */
      topLevelListed: number;
      /** 一覧を取っている途中のディレクトリの、直下のサブディレクトリ数。途中のディレクトリが無ければ 0 */
      topLevelTotal: number;
    }
  | {
      phase: 'scan';
      /** ダイジェスト比較と（変更があれば）mtime 確認まで終えたフォルダ数 */
      foldersScanned: number;
      /** 全ディレクトリで走査するフォルダ（VRChat 写真を含むフォルダ）の総数 */
      totalFolders: number;
    }
  | {
      phase: 'register';
      /** 処理済みのファイル数（画像として読めずに登録しなかったファイルも含む） */
      handled: number;
      /** 登録対象の新規ファイルの総数 */
      total: number;
      /** 直前に登録した写真の撮影月（ローカルタイムの `YYYY-MM`）。まだ登録していなければ undefined */
      currentMonth?: string;
    };

/**
 * createVRChatPhotoPathIndex の結果
 */
export interface PhotoIndexResult {
  /** 今回新たに登録した写真のモデル。登録対象が無ければ空 */
  createdModels: model.VRChatPhotoPathModel[];
  /**
   * メインの写真ディレクトリ（getVRChatPhotoDirPath）配下にある、ファイル名にワールドIDを含む写真の候補の絶対パス。
   * 差分スキャンでも、ダイジェストや mtime で登録対象から外れたファイルを含めて全件を返す。
   * 追加の写真ディレクトリは含めない。写真ファイル名からのワールド参加ログの取り込みは、
   * メインの写真ディレクトリだけを対象にするため
   */
  worldJoinPhotoPaths: string[];
}

/**
 * 起動してから取り込みの記録を消した写真。
 * スキャンの途中で消した写真を、そのスキャンが登録し直さないようにするために使う。
 */
const removedPhotoPaths: string[] = [];

/** どのフォルダの中身とも一致しない digest */
const STALE_FOLDER_DIGEST = FolderDigestSchema.parse('0'.repeat(32));

/**
 * 写真のあるフォルダを、次の差分スキャンで必ず見直させる。
 * 消えた写真を次のスキャンより前に戻すと、フォルダの中身は前回と同じに見えて飛ばされるため。
 */
const withStaleFolders = (
  states: PhotoFolderScanStates,
  photoPaths: readonly string[],
): PhotoFolderScanStates => {
  const folders = new Set(photoPaths.map((photo) => path.dirname(photo)));
  return Object.fromEntries(
    Object.entries(states).map(([folder, state]) => [
      folder,
      folders.has(path.normalize(folder))
        ? { ...state, digest: STALE_FOLDER_DIGEST }
        : state,
    ]),
  );
};

/**
 * 写真ディレクトリを走査してインデックスを更新する
 * logSync などから呼び出される
 *
 * ## 3段階フィルタリング
 * - Stage 1: フォルダダイジェストチェック（変更がないフォルダをスキップ）
 * - Stage 2: ファイルmtimeチェック（変更フォルダ内の新規ファイルを抽出）
 * - Stage 3: 画像処理 + DB保存
 *
 * ## メモリ最適化
 * - 初回/フルスキャン時は画像処理エンジンを初期化
 * - RSS監視で圧迫時に自動遅延
 * - バッチ間でキャッシュをクリア
 *
 * @param isIncremental true: 差分スキャン（ダイジェスト・mtime使用）、false: フルスキャン
 * @param onProgress 進捗表示用。フォルダ一覧の探索中は直下のサブディレクトリ 1 つごとと
 *                   ディレクトリ 1 つごとに `list` で、
 *                   フォルダの総数が確定したときとフォルダを 1 つ走査するたびに `scan` で、
 *                   登録対象の総数が確定したときとバッチを 1 つ処理するたびに `register` で呼ばれる。
 *                   登録対象が 1 件も無ければ `register` では呼ばれない
 * @returns 登録した写真のモデルと、メインの写真ディレクトリにあるワールドIDを含む写真の候補のパス
 */
export const createVRChatPhotoPathIndex = async (
  isIncremental = true,
  onProgress?: (progress: PhotoIndexProgress) => void,
): Promise<PhotoIndexResult> => {
  const startTime = performance.now();
  const targetDir = getVRChatPhotoDirPath();
  const settingStore = getSettingStore();
  const extraDirs = settingStore.getVRChatPhotoExtraDirList();

  // 画像処理エンジン初期化（未初期化の場合のみ）
  if (!isSharpInitialized()) {
    initializeSharp();
  }

  // メモリ監視を初期化
  const memoryMonitor = new MemoryMonitor({
    rssWarningThresholdMB: MEMORY_THRESHOLDS.warningMB,
    rssCriticalThresholdMB: MEMORY_THRESHOLDS.criticalMB,
    throttleDelayMs: 100,
    enableLogging: true,
  });

  const allDirs = [targetDir, ...extraDirs];
  let totalProcessed = 0;
  let batchNumber = 0;
  const allCreatedModels: model.VRChatPhotoPathModel[] = [];
  let worldJoinPhotoPaths: string[] = [];

  // スキップ統計の集計用
  const totalSkipStats: SkipStatistics = {
    digestErrors: { folderNotFound: 0, permissionDenied: 0 },
    readdirErrors: { folderNotFound: 0, permissionDenied: 0 },
    statErrors: { fileNotFound: 0, permissionDenied: 0 },
  };

  // フォルダスキャン状態を取得（差分スキャン用）
  const savedStates = isIncremental
    ? settingStore.getPhotoFolderScanStates()
    : {};
  const updatedStates: PhotoFolderScanStates = { ...savedStates };
  const removedBefore = removedPhotoPaths.length;
  /** このスキャンを始めてから記録を消した写真 */
  const removedDuringScan = () => removedPhotoPaths.slice(removedBefore);

  logger.info(
    `Starting photo index creation with ${allDirs.length} directories (mode: ${isIncremental ? 'incremental' : 'full'})`,
  );

  // effect-lint-allow-try-catch: 140行超のループ処理（continue/mutable state多用）を Effect.gen に変換するのは
  // 大規模リファクタリングが必要。finally はスキャン状態の永続化のみ。
  try {
    // Stage 1〜2 を全ディレクトリ分先に済ませ、登録対象の総数を確定させてから Stage 3 に進む。
    // 総数が分からないまま登録を始めると、進捗を割合で示せないため。
    const pendingFolders: {
      folderPathStr: string;
      currentDigest: FolderDigest;
      newFiles: string[];
      /** このフォルダを含むディレクトリ（配下のフォルダを含む）の一覧を取り始める直前の時刻。lastScannedAt として保存する */
      scannedAt: Date;
    }[] = [];

    // Stage 1〜2 に入る前に全ディレクトリのフォルダ一覧を取り、走査するフォルダの総数を確定させる。
    // ディレクトリごとに総数を数え直すと、2 つ目のディレクトリに入ったところで割合が下がり、
    // 進捗が逆行するため。
    const foldersPerDir: {
      folders: VRChatPhotoContainingFolderPath[];
      scannedAt: Date;
    }[] = [];
    const dirCount = allDirs.length;
    for (const [dirIndex, dir] of allDirs.entries()) {
      logger.debug(`Listing photo folders in directory: ${dir.value}`);
      // lastScannedAt には、Stage 3 の終了時刻ではなくファイル一覧を取る直前の時刻を保存する。
      // 一覧を取った後に作られたファイルは今回の対象に入らないが、mtime がこの時刻より新しいので
      // 次回の差分スキャンで拾われる。終了時刻を保存すると、登録中に作られたファイルの mtime が
      // lastScannedAt より古くなり、取り込み済みかを DB に問い合わせるまで見つからない。
      const scannedAt = new Date();
      const { folders, worldJoinPhotoPaths: dirWorldJoinPhotoPaths } =
        await getPhotoFolders(dir, (listed, total) => {
          onProgress?.({
            phase: 'list',
            dirsListed: dirIndex,
            dirCount,
            topLevelListed: listed,
            topLevelTotal: total,
          });
        });
      foldersPerDir.push({ folders, scannedAt });
      // 追加の写真ディレクトリ側の候補は捨てる（PhotoIndexResult.worldJoinPhotoPaths を参照）
      if (dir === targetDir) {
        worldJoinPhotoPaths = dirWorldJoinPhotoPaths;
      }
      onProgress?.({
        phase: 'list',
        dirsListed: dirIndex + 1,
        dirCount,
        topLevelListed: 0,
        topLevelTotal: 0,
      });
    }
    const totalFolders = foldersPerDir.reduce(
      (sum, { folders }) => sum + folders.length,
      0,
    );
    let foldersScanned = 0;
    onProgress?.({ phase: 'scan', foldersScanned, totalFolders });

    /** Stage 1〜2 を 1 フォルダ分行い、登録対象があれば pendingFolders に積む */
    const scanFolder = async (
      folderPath: VRChatPhotoContainingFolderPath,
      scannedAt: Date,
    ): Promise<void> => {
      // Stage 1: フォルダダイジェストチェック
      const changedFolder = await getChangedFolder(
        folderPath,
        savedStates,
        totalSkipStats,
      );
      if (changedFolder === null) {
        return;
      }

      // ブランド型をstringにキャストしてストレージアクセス（パスのみ）
      const folderPathStr = folderPath as string;
      // digestはFolderDigest型のまま保持（FolderScanStateSchema.digestと型統一）
      const { currentDigest } = changedFolder;

      const savedState = savedStates[folderPathStr];
      const lastScannedAt = savedState
        ? new Date(savedState.lastScannedAt)
        : null;

      // Stage 2: ファイルmtimeチェック
      const {
        newFiles: recentFiles,
        olderFiles,
        statErrors,
      } = await filterNewFilesByMtime(changedFolder, lastScannedAt);
      // ゴミ箱から戻した写真や、日時を保ったまま移してきた写真は、更新日時が古い。
      // 変わったフォルダでは、古くても取り込んでいないものを登録する。
      const indexed = await model.filterIndexedPhotoPaths(olderFiles);
      const newFiles = [
        ...recentFiles,
        ...olderFiles.filter((filePath) => !indexed.has(filePath)),
      ];

      // デバッグ: mtime フィルタ結果
      logger.debug(
        `[MtimeFilter] folder=${folderPathStr}, lastScannedAt=${lastScannedAt?.toISOString() ?? 'null'}, totalFiles=${changedFolder.fileNames.length}, newFiles=${newFiles.length}`,
      );

      // stat統計を集計
      totalSkipStats.statErrors.fileNotFound += statErrors.fileNotFound;
      totalSkipStats.statErrors.permissionDenied += statErrors.permissionDenied;

      if (newFiles.length === 0) {
        // ファイル削除のみの場合など（ダイジェスト変更だがmtimeでフィルタ後0件）
        // ダイジェストは更新する
        updatedStates[folderPathStr] = {
          digest: currentDigest,
          lastScannedAt: scannedAt.toISOString(),
        };
        return;
      }

      logger.debug(`Found ${newFiles.length} new files in: ${folderPathStr}`);
      pendingFolders.push({
        folderPathStr,
        currentDigest,
        newFiles,
        scannedAt,
      });
    };

    for (const { folders, scannedAt } of foldersPerDir) {
      for (const folderPath of folders) {
        await scanFolder(folderPath, scannedAt);
        foldersScanned++;
        onProgress?.({ phase: 'scan', foldersScanned, totalFolders });
      }
    }

    const totalNewFiles = pendingFolders.reduce(
      (sum, folder) => sum + folder.newFiles.length,
      0,
    );
    let handledFiles = 0;
    // 新規ファイルが無ければ件数を送らない。「0 / 0 枚」と表示しても伝わる情報が無いため
    if (totalNewFiles > 0) {
      onProgress?.({ phase: 'register', handled: 0, total: totalNewFiles });
    }

    for (const {
      folderPathStr,
      currentDigest,
      newFiles,
      scannedAt,
    } of pendingFolders) {
      // Stage 3: バッチ処理（画像処理 + DB保存）
      for (let i = 0; i < newFiles.length; i += PHOTO_METADATA_BATCH_SIZE) {
        const batch = newFiles.slice(i, i + PHOTO_METADATA_BATCH_SIZE);
        batchNumber++;

        // バッチ処理前にメモリをチェック
        await memoryMonitor.checkMemory(`batch ${batchNumber} start`);

        const batchStartTime = performance.now();
        const photosInBatch = await processPhotoBatch(batch);
        const removed = new Set(removedDuringScan());
        const processedBatch = photosInBatch.filter(
          ({ photoPath }) => !removed.has(photoPath),
        );

        if (processedBatch.length > 0) {
          const dbStartTime = performance.now();
          // DBエラーは予期しないエラーとしてSentryに送信
          // batch情報をログに記録してから再スロー
          let createdModels: model.VRChatPhotoPathModel[];
          // effect-lint-allow-try-catch: エラー情報補強してから再スロー（Sentry送信用）
          try {
            createdModels = await model.createOrUpdateListVRChatPhotoPath(
              processedBatch.map((photo) => ({
                photoPath: photo.photoPath,
                photoTakenAt: photo.takenAt,
                width: photo.width,
                height: photo.height,
              })),
            );
          } catch (dbError) {
            logger.error({
              message: `Database error saving photo batch ${batchNumber}`,
              stack:
                dbError instanceof Error ? dbError : new Error(String(dbError)),
              details: {
                batchNumber,
                batchSize: processedBatch.length,
                folderPath: folderPathStr,
                firstPhotoPath: processedBatch[0]?.photoPath,
              },
            });
            throw dbError;
          }
          const dbEndTime = performance.now();

          allCreatedModels.push(...createdModels);
          totalProcessed += processedBatch.length;

          const batchEndTime = performance.now();
          logger.debug(
            `Batch ${batchNumber}: Processed ${processedBatch.length} photos in ${(batchEndTime - batchStartTime).toFixed(2)} ms (metadata: ${(dbStartTime - batchStartTime).toFixed(2)} ms, DB: ${(dbEndTime - dbStartTime).toFixed(2)} ms)`,
          );
        }

        // 画像として処理できなかったファイルも「処理済み」に数える（数えないと 100% に届かない）
        handledFiles += batch.length;
        const lastPhoto = processedBatch.at(-1);
        onProgress?.({
          phase: 'register',
          handled: handledFiles,
          total: totalNewFiles,
          currentMonth: lastPhoto
            ? dateFns.format(lastPhoto.takenAt, 'yyyy-MM')
            : undefined,
        });
      }

      // フォルダスキャン状態を更新（時刻は一覧を取った時点のもの。scannedAt の説明を参照）
      updatedStates[folderPathStr] = {
        digest: currentDigest,
        lastScannedAt: scannedAt.toISOString(),
      };
    }
  } finally {
    // エラー発生時も途中経過を保存（次回スキャンで未処理分が再処理される）
    // effect-lint-allow-try-catch: finally 内の try-catch はオリジナルエラーを隠さないための防御的パターン。
    // 外側の try-finally と一体で機能するため個別変換は不可。
    try {
      settingStore.setPhotoFolderScanStates(
        withStaleFolders(updatedStates, removedDuringScan()),
      );
    } catch (stateError) {
      logger.error({
        message: 'Failed to persist photo folder scan states',
        stack:
          stateError instanceof Error
            ? stateError
            : new Error(String(stateError)),
      });
      // オリジナルエラーが伝播するようにここではre-throwしない
    }
  }

  const totalEndTime = performance.now();

  // スキップされたフォルダ/ファイルがあれば警告ログを出力
  const totalFolderSkipped =
    totalSkipStats.digestErrors.folderNotFound +
    totalSkipStats.digestErrors.permissionDenied +
    totalSkipStats.readdirErrors.folderNotFound +
    totalSkipStats.readdirErrors.permissionDenied;

  const totalFileSkipped =
    totalSkipStats.statErrors.fileNotFound +
    totalSkipStats.statErrors.permissionDenied;

  if (totalFolderSkipped > 0 || totalFileSkipped > 0) {
    logger.warn({
      message: `Photo scan skipped items due to errors: ${totalFolderSkipped} folders, ${totalFileSkipped} files`,
      details: {
        digestErrors: {
          folderNotFound: totalSkipStats.digestErrors.folderNotFound,
          permissionDenied: totalSkipStats.digestErrors.permissionDenied,
        },
        readdirErrors: {
          folderNotFound: totalSkipStats.readdirErrors.folderNotFound,
          permissionDenied: totalSkipStats.readdirErrors.permissionDenied,
        },
        statErrors: {
          fileNotFound: totalSkipStats.statErrors.fileNotFound,
          permissionDenied: totalSkipStats.statErrors.permissionDenied,
        },
      },
    });
  }

  if (totalProcessed === 0) {
    logger.debug('No new photos found to index.');
    return { createdModels: [], worldJoinPhotoPaths };
  }

  // メモリ使用状況のサマリーをログ出力
  await memoryMonitor.logSummary('createVRChatPhotoPathIndex');

  logger.info(
    `Photo index creation completed: ${totalProcessed} photos processed in ${(totalEndTime - startTime).toFixed(2)} ms (${batchNumber} batches, peak RSS: ${memoryMonitor.getPeakRssMB().toFixed(0)}MB)`,
  );

  return { createdModels: allCreatedModels, worldJoinPhotoPaths };
};

/**
 * 写真パスモデルを条件付きで取得する
 * コントローラー経由で一覧表示に利用される
 * ページネーション対応でメモリ使用量を抑える
 */
export const getVRChatPhotoPathList = async (query?: {
  gtPhotoTakenAt?: Date;
  ltPhotoTakenAt?: Date;
  orderByPhotoTakenAt: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}) => {
  return model.getVRChatPhotoPathList(query);
};

type PhotoPathModel = NonNullable<
  Awaited<ReturnType<typeof model.getVRChatPhotoPathByPhotoPath>>
>;

/** 取り込みの記録を消す。写真が元の場所に戻ったら、次のスキャンで取り込み直す */
const removePhotoFromIndex = async (
  pathModel: PhotoPathModel,
): Promise<void> => {
  removedPhotoPaths.push(pathModel.photoPath);
  await model.deleteVRChatPhotoPathModel(pathModel);
  const settingStore = getSettingStore();
  settingStore.setPhotoFolderScanStates(
    withStaleFolders(settingStore.getPhotoFolderScanStates(), [
      pathModel.photoPath,
    ]),
  );
};

/**
 * VRChat の写真のパスが有効かどうかを検証する。
 * 写真が消されていれば記録を消し、開いているすべてのウィンドウに知らせる。
 */
export const validateVRChatPhotoPathModel = async ({
  fullpath,
}: {
  fullpath: string;
}): Promise<
  | 'MODEL_NOT_FOUND'
  | 'VALID'
  | 'PHOTO_NOT_REACHABLE'
  | 'FILE_NOT_FOUND_MODEL_DELETED'
> => {
  const pathModel = await model.getVRChatPhotoPathByPhotoPath(fullpath);
  if (!pathModel) {
    return 'MODEL_NOT_FOUND';
  }
  if (fs.existsSyncSafe(pathModel.photoPath)) {
    return 'VALID';
  }
  if (!(await isPhotoDeleted(pathModel.photoPath))) {
    return 'PHOTO_NOT_REACHABLE';
  }
  await removePhotoFromIndex(pathModel);
  await getHost().shell.photoRemoved(pathModel.id);
  return 'FILE_NOT_FOUND_MODEL_DELETED';
};

/** 取り込んだ写真の一覧に無いパスを、削除の対象として渡された */
export class PhotoNotIndexed extends Data.TaggedError('PhotoNotIndexed')<{
  message: string;
}> {}

/** OS がファイルをゴミ箱へ移せなかった */
export class PhotoTrashFailed extends Data.TaggedError('PhotoTrashFailed')<{
  message: string;
}> {}

/**
 * 写真をゴミ箱へ移して取り込みの記録を消し、開いているすべてのウィンドウに知らせる。
 * 任意のファイルを消せないよう、アプリが取り込んだ写真だけを受け付ける。
 * 消されている写真は、移し終えたものとして扱う。
 *
 * @param photo 画面が持っている写真の ID とパス。ID は知らせにだけ使う
 */
export const trashVRChatPhoto = (photo: {
  id: string;
  photoPath: string;
}): Effect.Effect<void, PhotoNotIndexed | PhotoTrashFailed> =>
  Effect.gen(function* () {
    const pathModel = yield* Effect.promise(() =>
      model.getVRChatPhotoPathByPhotoPath(photo.photoPath),
    );
    const isGone = Effect.promise(() => isPhotoDeleted(photo.photoPath));
    if (pathModel) {
      yield* Effect.tryPromise({
        try: () => getHost().shell.trashItem(pathModel.photoPath),
        catch: (error) =>
          new PhotoTrashFailed({
            message: error instanceof Error ? error.message : String(error),
          }),
      }).pipe(
        Effect.catchTag('PhotoTrashFailed', (error) =>
          isGone.pipe(
            Effect.flatMap((gone) => (gone ? Effect.void : Effect.fail(error))),
          ),
        ),
      );
      yield* Effect.promise(() => removePhotoFromIndex(pathModel));
    } else if (!(yield* isGone)) {
      return yield* new PhotoNotIndexed({
        message: `Photo is not indexed: ${photo.photoPath}`,
      });
    }
    yield* Effect.promise(() => getHost().shell.photoRemoved(photo.id));
  });

/**
 * アプリの外へドラッグで渡す写真を、殻に預ける。
 * 任意のファイルを渡せないよう、画面からはパスでなく取り込んだ写真の ID を受け取る。
 * 消されている写真は渡さず、一覧からも外す。
 *
 * @returns 預けた番号と枚数。渡せる写真が 1 枚も無ければ null
 */
export const holdPhotosForDrag = async (
  ids: string[],
): Promise<{ dragId: string; count: number } | null> => {
  const pathById = await model.getVRChatPhotoPathsByIds(ids);
  const photoPaths: string[] = [];
  for (const id of ids) {
    const photoPath = pathById.get(id);
    if (photoPath === undefined) {
      continue;
    }
    if (fs.existsSyncSafe(photoPath)) {
      photoPaths.push(photoPath);
    } else {
      await validateVRChatPhotoPathModel({ fullpath: photoPath });
    }
  }
  if (photoPaths.length === 0) {
    return null;
  }
  return {
    dragId: await getHost().shell.holdDragFiles(photoPaths),
    count: photoPaths.length,
  };
};

/**
 * サムネイルを作る処理を並べる待ち行列。
 *
 * 元の写真を丸ごと読んで展開するため、1 枚で CPU を 1 コア使い切り、数十 MB のメモリを使う。
 * 頼みは画面ごと・写真ごとに別々に届くので、全体の枚数はここで抑える。
 */
const thumbnailQueue = new PQueue();

/** 作っている途中のサムネイル。同じ写真を同時に頼まれても 1 回だけ作る */
const pendingThumbnails = new Map<string, Promise<Buffer>>();

const generateThumbnail = (
  cacheKey: string,
  photoPath: string,
  width: number,
): Promise<Buffer> => {
  const pending = pendingThumbnails.get(cacheKey);
  if (pending) {
    return pending;
  }
  thumbnailQueue.concurrency =
    getGlobalMemoryMonitor().getRecommendedParallelLimit(
      PARALLEL_LIMITS.thumbnail,
    );
  const generated = thumbnailQueue
    .add(async () => {
      // 読んでいる間に書き換えられても次に気づけるように、読む前の更新日時を残す
      const photoMtime = await readMtime(photoPath);
      const photo = await fsPromises.readFile(photoPath);
      const thumbnail = await new Transformer(photo)
        .fastResize({ width })
        .webp(80);
      if (typeof photoMtime === 'number') {
        // 応答を遅らせないように、保存は待たない。失敗は saveThumbnailToCache がログに残す
        void saveThumbnailToCache(cacheKey, thumbnail, photoMtime);
      }
      return thumbnail;
    })
    .finally(() => pendingThumbnails.delete(cacheKey));
  pendingThumbnails.set(cacheKey, generated);
  return generated;
};

/** 写真ファイルの大きさ（バイト）。ファイルが読めなければ null */
export const getVRChatPhotoFileSize = (
  photoPath: string,
): Promise<number | null> =>
  Effect.runPromise(
    Effect.tryPromise(() => fsPromises.stat(photoPath)).pipe(
      Effect.match({ onSuccess: ({ size }) => size, onFailure: () => null }),
    ),
  );

/**
 * 画像ファイルを読み込み Base64 文字列で返す
 * テストやプレビュー生成で利用される
 *
 * メモリ効率のため、サムネイルはディスクキャッシュを使用:
 * - width指定時: WebP形式でキャッシュし、再利用
 * - 元サイズ時: キャッシュなし（大きすぎるため）
 */
export const getVRChatPhotoItemData = (params: {
  photoPath: string;
  // 指定しない場合は元画像のサイズをそのまま返す
  width?: number;
}): Effect.Effect<string, 'InputFileIsMissing'> =>
  Effect.tryPromise({
    try: async () => {
      const { photoPath, width } = params;
      // サムネイル（width指定あり）の場合はキャッシュを使用
      if (width !== undefined) {
        const cacheKey = generateCacheKey(photoPath, width);

        // キャッシュから取得を試みる（構造化された結果で判定）
        const cacheResult = await getCachedThumbnail(cacheKey, photoPath);

        // ts-patternでキャッシュ結果を処理
        const cachedData = match(cacheResult)
          .with({ status: 'hit' }, ({ data }) => data)
          .with({ status: 'miss' }, () => null)
          .with({ status: 'error' }, ({ error }) => {
            // エラー時はログ出力済み、生成にフォールバック
            logger.debug({
              message: `Cache read error for ${cacheKey}, regenerating thumbnail`,
              stack: error,
            });
            return null;
          })
          .exhaustive();

        if (cachedData) {
          return `data:image/webp;base64,${cachedData.toString('base64')}`;
        }

        const photoBuf = await generateThumbnail(cacheKey, photoPath, width);
        return `data:image/webp;base64,${photoBuf.toString('base64')}`;
      }

      // 元サイズの場合はキャッシュなし
      const photoBuf = await fsPromises.readFile(photoPath);
      return `data:image/${path
        .extname(photoPath)
        .replace('.', '')};base64,${photoBuf.toString('base64')}`;
    },
    catch: (error): 'InputFileIsMissing' => {
      return match(error)
        .with(
          P.intersection(P.instanceOf(Error), {
            message: P.string.includes('Input file is missing'),
          }),
          () => 'InputFileIsMissing' as const,
        )
        .with({ code: 'ENOENT' }, () => 'InputFileIsMissing' as const)
        .otherwise((e) => {
          // 予期しないエラーはre-throw（Sentryに送信）
          throw e instanceof Error ? e : new Error(JSON.stringify(e));
        });
    },
  });

/**
 * 軽量メタデータのみ取得する（初回クエリ用）
 * photoPath を含まないことでメモリ使用量を大幅に削減
 *
 * 使用例:
 * - 写真10万枚の場合、通常取得: ~19.3MB → 軽量取得: ~5MB (約74%削減)
 */
export const getVRChatPhotoMetadataList = async (query?: {
  gtPhotoTakenAt?: Date;
  ltPhotoTakenAt?: Date;
  orderByPhotoTakenAt: 'asc' | 'desc';
}) => {
  return model.getVRChatPhotoMetadataList(query);
};

/**
 * 指定されたIDの写真パスをオンデマンドでバッチ取得
 * 表示に必要な範囲のみ取得することでメモリ使用量を削減
 *
 * @param ids 取得したい写真のIDリスト
 * @returns Map<id, photoPath>
 */
export const getVRChatPhotoPathsByIds = async (ids: string[]) => {
  return model.getVRChatPhotoPathsByIds(ids);
};

/**
 * バッチサムネイル取得の結果
 */
export interface BatchThumbnailResult {
  /** 成功したサムネイル（photoPath -> base64Data） */
  success: Map<string, string>;
  /** 失敗したパスと理由 */
  failed: {
    photoPath: string;
    reason: 'file_not_found' | 'unexpected_error';
    message: string;
  }[];
}

/**
 * サムネイルをまとめて読む。無いものは作る。
 *
 * 同時に作る枚数は thumbnailQueue が決めるので、まとめて頼んでも速くはならない。
 * 頼んだ分は取り消せないため、画面からは見えなくなった写真を外せるように 1 枚ずつ頼む。
 *
 * @param photoPaths 取得したい写真のパスリスト
 * @param width サムネイルの幅（省略時は一覧の幅）
 * @returns 成功したサムネイルと失敗情報を含む構造化された結果
 */
export const getBatchThumbnails = async (
  photoPaths: string[],
  width = THUMBNAIL_WIDTH,
): Promise<BatchThumbnailResult> => {
  const success = new Map<string, string>();
  const failed: BatchThumbnailResult['failed'] = [];

  const results = await Promise.all(
    photoPaths.map(async (photoPath) => ({
      photoPath,
      // 予期しない失敗（defect）も含めて受け取り、1 枚の失敗で全体を止めない
      exit: await Effect.runPromiseExit(
        getVRChatPhotoItemData({ photoPath, width }),
      ),
    })),
  );

  for (const { photoPath, exit } of results) {
    if (Exit.isSuccess(exit)) {
      success.set(photoPath, exit.value);
    } else {
      // 予期されたエラー（InputFileIsMissing）かdefect（予期しないエラー）かを判別
      const failureOpt = Cause.findErrorOption(exit.cause);
      if (Option.isSome(failureOpt)) {
        // 予期されたエラー: ファイルが見つからない
        failed.push({
          photoPath,
          reason: 'file_not_found',
          message: failureOpt.value,
        });
      } else {
        // 予期しないエラー（画像処理内部エラー等）
        const dieOpt = Result.getSuccess(Cause.findDefect(exit.cause));
        const unexpectedError = (() => {
          if (!Option.isSome(dieOpt)) {
            return new Error('Unknown error');
          }
          return dieOpt.value instanceof Error
            ? dieOpt.value
            : new Error(String(dieOpt.value));
        })();
        // Sentryに送信されるのは logger.error() 経由
        logger.error({
          message: 'Unexpected error during batch thumbnail fetch',
          stack: unexpectedError,
          details: { photoPath },
        });
        failed.push({
          photoPath,
          reason: 'unexpected_error',
          message: unexpectedError.message,
        });
      }
    }
  }

  // 失敗があった場合はサマリーログを出力
  if (failed.length > 0) {
    logger.info({
      message: `Batch thumbnail fetch completed with failures`,
      details: {
        totalRequested: photoPaths.length,
        successCount: success.size,
        failedCount: failed.length,
      },
    });
  }

  return { success, failed };
};
