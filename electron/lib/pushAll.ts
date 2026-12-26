/**
 * 配列の末尾に、別の配列の要素をすべて足す。
 *
 * `target.push(...items)` は要素を 1 つずつ引数として積むので、十数万件を超えると
 * `Maximum call stack size exceeded` で落ちる。件数の上限が無いもの（1 か月分のログの行など）はこれで足す。
 */
export const pushAll = <T>(target: T[], items: readonly T[]): void => {
  for (const item of items) {
    target.push(item);
  }
};
