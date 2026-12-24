import { useEffect, useState } from 'react';

import { trpcClient } from '@/trpc';

import { THUMBNAIL_WIDTH } from '../../../electron/constants/thumbnail';
import { logger } from '../lib/logger';
import { LRUCache } from '../lib/lruCache';
import {
  createThumbnailQueue,
  type ThumbnailFailure,
  type ThumbnailOutcome,
} from '../lib/thumbnailQueue';
import { logTRPCFetchError } from '../lib/trpcErrorLogger';

/** 手元に残すサムネイルの枚数 */
const CACHE_MAX_SIZE = 500;

/** 一度にこの数以上失敗したら、個別のファイルではなく環境の問題とみなしてエラーとして知らせる */
const MULTIPLE_FAILURE_THRESHOLD = 5;

/** 手元のサムネイル。表示する場所が違っても同じ写真を使い回せるように、ウィンドウで 1 つだけ持つ。 */
const cache = new LRUCache<string, string>(CACHE_MAX_SIZE);

type OutcomeListener = (outcome: ThumbnailOutcome) => void;

/** 写真の場所 → 結果を待つ表示 */
const listeners = new Map<string, Set<OutcomeListener>>();

const subscribe = (path: string, listener: OutcomeListener): (() => void) => {
  const pathListeners = listeners.get(path) ?? new Set();
  listeners.set(path, pathListeners.add(listener));
  return () => {
    pathListeners.delete(listener);
    if (pathListeners.size === 0 && listeners.get(path) === pathListeners) {
      listeners.delete(path);
    }
  };
};

const loadThumbnail = async (path: string): Promise<ThumbnailOutcome> => {
  // effect-lint-allow-try-catch: React フロントエンド境界
  try {
    const { success, failed } =
      await trpcClient.vrchatPhoto.getBatchThumbnails.query({
        photoPaths: [path],
        width: THUMBNAIL_WIDTH,
      });
    const loaded = success[0];
    return loaded
      ? { status: 'loaded', data: loaded.data }
      : {
          status: 'failed',
          error: new Error(failed[0]?.reason ?? 'no_response'),
        };
  } catch (error) {
    logTRPCFetchError(error, { operation: 'fetch thumbnail' });
    return { status: 'failed', error };
  }
};

const reportFailures = (failures: ThumbnailFailure[]): void => {
  const { error } = failures[0];
  if (failures.length >= MULTIPLE_FAILURE_THRESHOLD) {
    logger.error({
      message: `Multiple thumbnail fetches failed (${failures.length} files) - possible system issue`,
      error,
      details: {
        failedCount: failures.length,
        samplePaths: failures.slice(0, 3).map(({ path }) => path),
      },
    });
  } else {
    logger.warn({
      message: 'Some thumbnails failed to load',
      error,
      details: { failedCount: failures.length, firstPath: failures[0].path },
    });
  }
};

/** 頼む順番を全部の写真で決めるため、待ち行列もウィンドウで 1 つだけ持つ。 */
const queue = createThumbnailQueue({
  load: loadThumbnail,
  isCached: (path) => cache.has(path),
  onOutcome: (path, outcome) => {
    if (outcome.status === 'loaded') {
      cache.set(path, outcome.data);
    }
    for (const listener of listeners.get(path) ?? []) {
      listener(outcome);
    }
  },
  onFailures: reportFailures,
});

/**
 * この後で見えそうな写真のサムネイルを、近い順に先読みする。
 * 呼ぶたびに前の指定と入れ替わり、もう近くない写真は読まない。
 */
export const prefetchThumbnails = queue.setPrefetch;

/**
 * 写真 1 枚のサムネイルと、読めなかったかどうか。
 *
 * @param enabled 画面の近くにあるか。離れたら、まだ頼んでいない分は取り下げる
 */
export function useThumbnailState(
  photoPath: string,
  enabled = true,
): { data: string | undefined; hasFailed: boolean } {
  const [settled, setSettled] = useState<{
    path: string;
    outcome: ThumbnailOutcome;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !photoPath) {
      return;
    }
    const settle: OutcomeListener = (outcome) =>
      setSettled({ path: photoPath, outcome });
    const cached = cache.get(photoPath);
    if (cached !== undefined) {
      settle({ status: 'loaded', data: cached });
      return;
    }
    const unsubscribe = subscribe(photoPath, settle);
    const cancel = queue.want(photoPath);
    return () => {
      cancel();
      unsubscribe();
    };
  }, [photoPath, enabled]);

  // 別の写真に替わった直後は、前の写真の結果を返さない。
  const outcome = settled?.path === photoPath ? settled.outcome : null;
  return {
    data: outcome?.status === 'loaded' ? outcome.data : cache.get(photoPath),
    hasFailed: outcome?.status === 'failed',
  };
}

/** 写真 1 枚のサムネイル。まだ無い間は undefined */
export const useThumbnail = (
  photoPath: string,
  enabled = true,
): string | undefined => useThumbnailState(photoPath, enabled).data;
