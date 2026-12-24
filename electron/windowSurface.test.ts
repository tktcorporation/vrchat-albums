import * as fs from 'node:fs';
import * as path from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const nativeTheme = vi.hoisted(() => ({
  shouldUseDarkColors: false,
  shouldUseHighContrastColors: false,
}));
vi.mock('electron', () => ({ nativeTheme, ipcMain: {} }));

import { surfaceColor, surfaceEdge } from './windowSurface';

/** `src/index.css` の `--名前: 色相 彩度% 明度%` を、先頭から数えて `index` 番目の定義で読み、#rrggbb にする */
const cssColor = (name: string, index: number): string => {
  const css = fs.readFileSync(
    path.join(import.meta.dirname, '../src/index.css'),
    'utf8',
  );
  const definitions = [
    ...css.matchAll(new RegExp(`--${name}: (\\d+) (\\d+)% (\\d+)%;`, 'g')),
  ];
  const [h, s, l] = definitions[index].slice(1).map(Number);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const value = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
};

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5]
    .map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((c) => (c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('ウィンドウの面と縁', () => {
  beforeEach(() => {
    nativeTheme.shouldUseDarkColors = false;
    nativeTheme.shouldUseHighContrastColors = false;
  });

  it('面の色は、画面の背景のトークンと同じにする', () => {
    expect(surfaceColor('page')).toBe(cssColor('background', 0));
    expect(surfaceColor('stage')).toBe(cssColor('stage', 0));
    nativeTheme.shouldUseDarkColors = true;
    expect(surfaceColor('page')).toBe(cssColor('background', 1));
    expect(surfaceColor('stage')).toBe(cssColor('stage', 1));
  });

  it('暗い面の縁は、黒い背景に対して 3:1 以上の明るさにする', () => {
    nativeTheme.shouldUseDarkColors = true;
    const edge = surfaceEdge('page');
    expect(edge).not.toBeNull();
    expect((luminance(edge ?? '#000000') + 0.05) / 0.05).toBeGreaterThan(3);
  });

  it('明るい面の縁は OS に任せ、写真のウィンドウはテーマによらず明るくする', () => {
    expect(surfaceEdge('page')).toBeNull();
    expect(surfaceEdge('stage')).not.toBeNull();
  });

  it('コントラスト テーマでは、利用者が選んだ縁の色を残す', () => {
    nativeTheme.shouldUseDarkColors = true;
    nativeTheme.shouldUseHighContrastColors = true;
    expect(surfaceEdge('page')).toBeNull();
    expect(surfaceEdge('stage')).toBeNull();
  });
});
