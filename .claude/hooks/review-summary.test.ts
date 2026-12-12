import { describe, expect, test } from 'bun:test';
import { roundSummary } from './pr-review-gate.ts';

const sha = 'a'.repeat(40);

describe('roundSummary', () => {
  test('証跡の件数の推移に、最後のラウンドのレビュアーを残す', () => {
    expect(roundSummary({ count: 0, sha, reviewer: 'codex', accepted: false })).toBe('0(codex)');
    expect(roundSummary({ count: 0, sha, reviewer: 'fallback', accepted: false })).toBe(
      '0(fallback)',
    );
    expect(roundSummary({ count: 3, sha, reviewer: 'other', accepted: false })).toBe('3');
  });
});
