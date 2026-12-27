import { describe, expect, test } from 'bun:test';
import { terminalSize } from '../src/tui/terminal-size';

describe('terminalSize', () => {
  test('stream が無いときは fallback を返す', () => {
    expect(terminalSize(undefined, { columns: 100, rows: 40 })).toEqual({ columns: 100, rows: 40 });
    expect(terminalSize(null, { columns: 80, rows: 24 })).toEqual({ columns: 80, rows: 24 });
  });

  test('columns/rows が number のときだけ採用する', () => {
    expect(terminalSize({ columns: 120, rows: 30 }, { columns: 100, rows: 40 })).toEqual({
      columns: 120,
      rows: 30,
    });
    expect(terminalSize({ columns: '80', rows: 10 }, { columns: 100, rows: 40 })).toEqual({
      columns: 100,
      rows: 10,
    });
  });
});
