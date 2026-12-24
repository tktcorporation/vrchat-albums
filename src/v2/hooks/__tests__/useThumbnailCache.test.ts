import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, logger } = vi.hoisted(() => ({
  query: vi.fn(),
  logger: { warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/trpc', () => ({
  trpcClient: { vrchatPhoto: { getBatchThumbnails: { query } } },
}));
vi.mock('../../lib/logger', () => ({ logger }));

import {
  prefetchThumbnails,
  useThumbnail,
  useThumbnailState,
} from '../useThumbnailCache';

const succeed = async ({ photoPaths }: { photoPaths: string[] }) => ({
  success: photoPaths.map((photoPath) => ({
    photoPath,
    data: `data:${photoPath}`,
  })),
  failed: [],
});
const failWith =
  (reason: string) =>
  async ({ photoPaths }: { photoPaths: string[] }) => ({
    success: [],
    failed: photoPaths.map((photoPath) => ({
      photoPath,
      reason,
      message: reason,
    })),
  });

/** 手元のサムネイルはテストの間も残るので、毎回違う写真を使う */
let photoNumber = 0;
const newPath = () => `/photo/${photoNumber++}.png`;
const requestedPaths = () =>
  query.mock.calls.flatMap(([{ photoPaths }]) => photoPaths);

beforeEach(() => {
  vi.clearAllMocks();
  query.mockImplementation(succeed);
});

describe('useThumbnail', () => {
  it('届いたサムネイルを返し、次からは頼まずに手元のものを返す', async () => {
    const path = newPath();
    const { result, unmount } = renderHook(() => useThumbnail(path));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(`data:${path}`));
    unmount();
    const again = renderHook(() => useThumbnail(path));
    expect(again.result.current).toBe(`data:${path}`);
    expect(requestedPaths()).toStrictEqual([path]);
  });

  it('画面から遠い写真と、場所の分からない写真は頼まない', async () => {
    const path = newPath();
    renderHook(() => useThumbnail(path, false));
    renderHook(() => useThumbnail('', true));
    await act(async () => {});
    expect(query).not.toHaveBeenCalled();
  });

  it('同じ写真を何か所で見せても 1 回だけ頼む', async () => {
    const path = newPath();
    const first = renderHook(() => useThumbnail(path));
    const second = renderHook(() => useThumbnail(path));
    await waitFor(() => expect(first.result.current).toBe(`data:${path}`));
    expect(second.result.current).toBe(`data:${path}`);
    expect(requestedPaths()).toStrictEqual([path]);
  });

  it('頼む前に画面から離れた写真は頼まない', async () => {
    const release: (() => void)[] = [];
    query.mockImplementation(async (input: { photoPaths: string[] }) => {
      await new Promise<void>((resolve) => release.push(resolve));
      return succeed(input);
    });
    const busy = Array.from({ length: 6 }, newPath);
    for (const path of busy) {
      renderHook(() => useThumbnail(path));
    }
    const passed = newPath();
    const { rerender } = renderHook(
      ({ enabled }) => useThumbnail(passed, enabled),
      { initialProps: { enabled: true } },
    );
    rerender({ enabled: false });
    await act(async () => release.forEach((resolve) => resolve()));
    expect(requestedPaths()).toStrictEqual(busy);
  });

  it('別の写真に替わった直後は、前の写真の絵を返さない', async () => {
    const [before, after] = [newPath(), newPath()];
    const { result, rerender } = renderHook(({ path }) => useThumbnail(path), {
      initialProps: { path: before },
    });
    await waitFor(() => expect(result.current).toBe(`data:${before}`));
    rerender({ path: after });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(`data:${after}`));
  });
});

describe('先読み', () => {
  it('先に読んだ写真は、見えたときに頼まず返す', async () => {
    const path = newPath();
    prefetchThumbnails(() => [path]);
    await act(async () => {});
    const { result } = renderHook(() => useThumbnail(path));
    expect(result.current).toBe(`data:${path}`);
    expect(requestedPaths()).toStrictEqual([path]);
  });
});

describe('読めなかった写真', () => {
  it('失敗を返し、少なければ警告に留める', async () => {
    query.mockImplementation(failWith('file_not_found'));
    const path = newPath();
    const { result } = renderHook(() => useThumbnailState(path));
    await waitFor(() =>
      expect(result.current).toStrictEqual({
        data: undefined,
        hasFailed: true,
      }),
    );
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('5 件以上なら 1 件のエラーにまとめて知らせる', async () => {
    query.mockImplementation(failWith('unexpected_error'));
    const paths = Array.from({ length: 5 }, newPath);
    prefetchThumbnails(() => paths);
    await waitFor(() => expect(logger.error).toHaveBeenCalledTimes(1));
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ failedCount: 5 }),
      }),
    );
  });

  it('前の写真が後から届いても、今の写真の結果を上書きしない', async () => {
    const [before, after] = [newPath(), newPath()];
    let releaseBefore: (() => void) | undefined;
    query.mockImplementation(async (input: { photoPaths: string[] }) => {
      if (input.photoPaths[0] === after) {
        return failWith('unexpected_error')(input);
      }
      await new Promise<void>((resolve) => {
        releaseBefore = resolve;
      });
      return succeed(input);
    });
    const { result, rerender } = renderHook(
      ({ path }) => useThumbnailState(path),
      { initialProps: { path: before } },
    );
    rerender({ path: after });
    await waitFor(() => expect(result.current.hasFailed).toBe(true));
    await act(async () => releaseBefore?.());
    expect(result.current.hasFailed).toBe(true);
  });

  it('呼び出しごと失敗しても、次の写真は読める', async () => {
    query.mockRejectedValueOnce(new Error('connection lost'));
    const [lost, path] = [newPath(), newPath()];
    const failed = renderHook(() => useThumbnailState(lost));
    await waitFor(() => expect(failed.result.current.hasFailed).toBe(true));
    const next = renderHook(() => useThumbnail(path));
    await waitFor(() => expect(next.result.current).toBe(`data:${path}`));
  });
});
