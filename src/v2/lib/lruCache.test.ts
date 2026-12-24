import { describe, expect, it } from 'vitest';

import { LRUCache } from './lruCache';

const filled = (maxSize: number, keys: string[]) => {
  const cache = new LRUCache<string, string>(maxSize);
  for (const key of keys) {
    cache.set(key, `value-${key}`);
  }
  return cache;
};
const remaining = (cache: LRUCache<string, string>) =>
  ['a', 'b', 'c', 'd'].filter((key) => cache.has(key));

describe('LRUCache', () => {
  it('上限を超えると最も古いものを捨てる', () => {
    expect(remaining(filled(3, ['a', 'b', 'c', 'd']))).toStrictEqual([
      'b',
      'c',
      'd',
    ]);
    expect(remaining(filled(1, ['a', 'b']))).toStrictEqual(['b']);
  });

  it('読んだものは新しい扱いになる', () => {
    const cache = filled(3, ['a', 'b', 'c']);
    expect(cache.get('a')).toBe('value-a');
    cache.set('d', 'value-d');
    expect(remaining(cache)).toStrictEqual(['a', 'c', 'd']);
  });

  it('同じキーに入れ直すと、ほかを捨てずに値を替えて新しい扱いにする', () => {
    const cache = filled(3, ['a', 'b', 'c']);
    cache.set('a', 'updated');
    expect(remaining(cache)).toStrictEqual(['a', 'b', 'c']);
    cache.set('d', 'value-d');
    expect(remaining(cache)).toStrictEqual(['a', 'c', 'd']);
    expect(cache.get('a')).toBe('updated');
  });

  it('has は順番を変えない', () => {
    const cache = filled(3, ['a', 'b', 'c']);
    expect(cache.has('a')).toBe(true);
    cache.set('d', 'value-d');
    expect(cache.has('a')).toBe(false);
  });
});
