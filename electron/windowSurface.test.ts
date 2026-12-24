import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { nativeTheme, ipcMain } = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events');
  return {
    nativeTheme: Object.assign(new EventEmitter(), {
      shouldUseDarkColors: false,
      shouldUseHighContrastColors: false,
      themeSource: 'system',
    }),
    ipcMain: new EventEmitter(),
  };
});
vi.mock('electron', () => ({ nativeTheme, ipcMain }));

import {
  followTheme,
  registerThemeSource,
  surfaceColor,
  surfaceEdge,
} from './windowSurface';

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

describe('テーマに合わせた塗り直し', () => {
  registerThemeSource();
  const chooseTheme = (theme: unknown) => ipcMain.emit('theme', {}, theme);
  const openWindow = (surface: 'page' | 'stage') => {
    const window = Object.assign(new EventEmitter(), {
      setBackgroundColor: vi.fn(),
      setAccentColor: vi.fn(),
    });
    followTheme(window as unknown as BrowserWindow, surface);
    return window;
  };

  beforeEach(() => {
    vi.stubGlobal('process', { ...process, platform: 'win32' });
    nativeTheme.shouldUseDarkColors = false;
    nativeTheme.shouldUseHighContrastColors = false;
  });
  afterEach(() => {
    chooseTheme('system');
    vi.unstubAllGlobals();
  });

  it('OS のテーマが変わると、開いているウィンドウを塗り直す', () => {
    const window = openWindow('page');
    expect(window.setBackgroundColor).toHaveBeenLastCalledWith('#ffffff');
    expect(window.setAccentColor).toHaveBeenLastCalledWith(null);
    nativeTheme.shouldUseDarkColors = true;
    nativeTheme.emit('updated');
    expect(window.setBackgroundColor).toHaveBeenLastCalledWith('#141415');
    expect(window.setAccentColor).toHaveBeenLastCalledWith('#5a5a62');
  });

  it('設定で選んだテーマを、OS のテーマより優先する', () => {
    nativeTheme.shouldUseDarkColors = true;
    const window = openWindow('page');
    chooseTheme('light');
    expect(window.setBackgroundColor).toHaveBeenLastCalledWith('#ffffff');
    expect(window.setAccentColor).toHaveBeenLastCalledWith(null);
  });

  it('明るいテーマでも、アプリ全体の外観は明るい側に固定しない', () => {
    chooseTheme('dark');
    expect(nativeTheme.themeSource).toBe('dark');
    chooseTheme('light');
    expect(nativeTheme.themeSource).toBe('system');
  });

  it('知らない値は無視する', () => {
    chooseTheme('dark');
    chooseTheme('sepia');
    expect(nativeTheme.themeSource).toBe('dark');
  });

  it('縁の色を選べない OS では、縁に触らない', () => {
    vi.stubGlobal('process', { ...process, platform: 'darwin' });
    expect(openWindow('stage').setAccentColor).not.toHaveBeenCalled();
  });

  it('閉じたウィンドウは塗らない', () => {
    const window = openWindow('page');
    window.emit('closed');
    window.setBackgroundColor.mockClear();
    nativeTheme.emit('updated');
    expect(window.setBackgroundColor).not.toHaveBeenCalled();
  });
});
