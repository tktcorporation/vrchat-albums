import { describe, expect, it, vi } from 'vitest';

import {
  createThumbnailQueue,
  type ThumbnailFailure,
  type ThumbnailOutcome,
} from './thumbnailQueue';

/** 頼みを受けたまま待たせ、テストの側で 1 枚ずつ終わらせる */
const setup = () => {
  const waiting = new Map<string, (outcome: ThumbnailOutcome) => void>();
  const requested: string[] = [];
  const cached = new Set<string>();
  const onFailures = vi.fn<(failures: ThumbnailFailure[]) => void>();
  const queue = createThumbnailQueue({
    load: (path) => {
      requested.push(path);
      return new Promise((resolve) => waiting.set(path, resolve));
    },
    isCached: (path) => cached.has(path),
    onOutcome: (path, outcome) => {
      if (outcome.status === 'loaded') {
        cached.add(path);
      }
    },
    onFailures,
  });
  const finish = async (path: string, outcome?: ThumbnailOutcome) => {
    const resolve = waiting.get(path);
    waiting.delete(path);
    resolve?.(outcome ?? { status: 'loaded', data: path });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };
  const finishAll = async () => {
    while (waiting.size > 0) {
      await finish([...waiting.keys()][0]);
    }
  };
  return {
    queue,
    requested,
    waiting,
    cached,
    onFailures,
    finish,
    finishAll,
  };
};

const names = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);

describe('createThumbnailQueue', () => {
  it('通り過ぎた写真は、頼む前なら取り下げる', async () => {
    const { queue, requested, waiting, finishAll } = setup();
    const cancels = names('passed', 100).map((path) => queue.want(path));
    expect(waiting.size).toBe(6);
    for (const cancel of cancels) {
      cancel();
    }
    queue.want('here');
    await finishAll();
    expect(requested).toHaveLength(7);
    expect(requested.at(-1)).toBe('here');
  });

  it('見えている写真を先読みより先に頼む', async () => {
    const { queue, requested, finishAll } = setup();
    queue.setPrefetch(() => names('ahead', 10));
    expect(requested).toStrictEqual(names('ahead', 2));
    for (const path of names('seen', 20)) {
      queue.want(path);
    }
    await finishAll();
    expect(requested.slice(2, 22)).toStrictEqual(names('seen', 20));
    expect(requested).toHaveLength(30);
  });

  it('先読みは新しい指定と入れ替わる', async () => {
    const { queue, requested, finishAll } = setup();
    queue.setPrefetch(() => names('old', 50));
    const started = requested.length;
    queue.setPrefetch(() => names('new', 3));
    await finishAll();
    expect(requested.slice(started)).toStrictEqual(names('new', 3));
  });

  it('同じ写真を同時に 2 度は頼まない', async () => {
    const { queue, requested, finishAll } = setup();
    queue.setPrefetch(() => ['a']);
    queue.want('a');
    queue.want('a');
    await finishAll();
    expect(requested).toStrictEqual(['a']);
  });

  it('同じ写真を待つ表示が残っていれば取り下げない', async () => {
    const { queue, requested, finishAll } = setup();
    names('busy', 6).forEach((path) => queue.want(path));
    const cancel = queue.want('shared');
    queue.want('shared');
    cancel();
    cancel();
    await finishAll();
    expect(requested).toContain('shared');
  });

  it('頼んだ後に古い表示が離れても、新しい表示の待ちは残る', async () => {
    const { queue, requested, finish, finishAll } = setup();
    const cancelFirst = queue.want('a');
    await finish('a', { status: 'failed', error: new Error('x') });
    names('busy', 6).forEach((path) => queue.want(path));
    queue.want('a');
    cancelFirst();
    await finishAll();
    expect(requested.filter((path) => path === 'a')).toHaveLength(2);
  });

  it('失敗は、頼むものが無くなってから 1 度にまとめて知らせる', async () => {
    const { queue, onFailures, finish } = setup();
    const error = new Error('missing');
    const paths = names('photo', 8);
    paths.forEach((path) => queue.want(path));
    for (const path of paths) {
      expect(onFailures).not.toHaveBeenCalled();
      await finish(path, { status: 'failed', error });
    }
    expect(onFailures).toHaveBeenCalledExactlyOnceWith(
      paths.map((path) => ({ path, error })),
    );
  });

  it('同じ写真が続けて失敗しても 1 枚と数える', async () => {
    const { queue, onFailures, finish } = setup();
    const error = new Error('broken');
    queue.want('slow');
    for (let attempt = 0; attempt < 3; attempt++) {
      queue.want('broken');
      await finish('broken', { status: 'failed', error });
    }
    await finish('slow');
    expect(onFailures).toHaveBeenCalledExactlyOnceWith([
      { path: 'broken', error },
    ]);
  });

  it('読めなかった写真は、先読みでは読み直さず、見えたときに読み直す', async () => {
    const { queue, requested, finish } = setup();
    queue.setPrefetch(() => ['broken']);
    await finish('broken', { status: 'failed', error: new Error('broken') });
    queue.setPrefetch(() => ['broken']);
    expect(requested).toStrictEqual(['broken']);
    queue.want('broken');
    expect(requested).toStrictEqual(['broken', 'broken']);
  });

  it('一度読めた写真は、また先読みの対象に戻る', async () => {
    const { queue, requested, cached, finish } = setup();
    queue.want('a');
    await finish('a', { status: 'failed', error: new Error('writing') });
    queue.want('a');
    await finish('a');
    cached.delete('a');
    queue.setPrefetch(() => ['a']);
    expect(requested).toStrictEqual(['a', 'a', 'a']);
  });

  it('先読みは、1 枚頼むたびにその時点の近い写真を選ぶ', async () => {
    const { queue, requested, finish } = setup();
    let nearby = names('before', 10);
    queue.setPrefetch(() => nearby);
    nearby = names('after', 10);
    await finish('before0');
    expect(requested).toStrictEqual(['before0', 'before1', 'after0']);
  });
});
