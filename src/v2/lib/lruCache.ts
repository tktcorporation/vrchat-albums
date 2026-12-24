/**
 * 数の上限を超えたら、最も長く使われていないものから捨てるキャッシュ。
 * Map が挿入した順を保つことを使い、読んだものを末尾へ移して新しさの順に並べる。
 */
export class LRUCache<K, V> {
  private readonly entries = new Map<K, V>();

  constructor(private readonly maxSize: number) {}

  /** 値を読み、最近使ったものとして扱う */
  get(key: K): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    this.entries.delete(key);
    const oldest = this.entries.keys().next();
    if (this.entries.size >= this.maxSize && !oldest.done) {
      this.entries.delete(oldest.value);
    }
    this.entries.set(key, value);
  }

  /** あるかどうかだけを見る。使ったことにはしない */
  has(key: K): boolean {
    return this.entries.has(key);
  }
}
