import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { cn } from './utils';

const theme = readFileSync(
  path.join(import.meta.dirname, '../../index.css'),
  'utf8',
);
const tokensOf = (kind: string) =>
  [...theme.matchAll(new RegExp(`^  --${kind}-([a-z]+):`, 'gm'))].map(
    ([, name]) => name,
  );

describe('cn', () => {
  it.each([
    ['radius', 'rounded', 'full'],
    ['shadow', 'shadow', 'none'],
    ['spacing', 'h', '8'],
  ])('index.css の %s の名前をすべて上書きできる', (kind, prefix, other) => {
    const names = tokensOf(kind);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(cn(`${prefix}-${name}`, `${prefix}-${other}`)).toBe(
        `${prefix}-${other}`,
      );
      expect(cn(`${prefix}-${other}`, `${prefix}-${name}`)).toBe(
        `${prefix}-${name}`,
      );
    }
  });
});
