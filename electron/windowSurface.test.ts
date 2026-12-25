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
      inForcedColorsMode: false,
      themeSource: 'system',
    }),
    ipcMain: new EventEmitter(),
  };
});
const systemPreferences = vi.hoisted(() => ({ registerDefaults: vi.fn() }));
vi.mock('electron', () => ({ nativeTheme, ipcMain, systemPreferences }));

import { GLASS_ARGUMENT, SQUARE_ARGUMENT } from './lib/windowFrameArguments';
import {
  followTheme,
  frameArguments,
  registerThemeSource,
  roundWindowCorners,
  surfaceColor,
  surfaceEdge,
  surfaceOptions,
} from './windowSurface';

const css = fs.readFileSync(
  path.join(import.meta.dirname, '../src/index.css'),
  'utf8',
);
/** `selector` のブロックで `--name` に入れた値を、`pattern` の部分に分けて数で読む。無ければ `fallback` のブロックで読む */
const cssNumbers = (
  name: string,
  pattern: string,
  [selector, ...fallback]: string[],
): number[] => {
  if (!selector) {
    throw new Error(`--${name} が src/index.css に見つからない`);
  }
  const start = css.indexOf(`\n  ${selector} {`);
  const found = new RegExp(`--${name}: ${pattern};`).exec(
    css.slice(start, css.indexOf('\n  }', start)),
  );
  return found
    ? found.slice(1).map(Number)
    : cssNumbers(name, pattern, fallback);
};

/** `--名前: 色相 彩度% 明度%` を #rrggbb にする */
const cssColor = (name: string, selectors: string[]): string => {
  const [h, s, l] = cssNumbers(
    name,
    String.raw`(\d+) (\d+)% (\d+)%`,
    selectors,
  );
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

/** `top` を濃さ `alpha`（0〜1）で `under` に重ねた色 */
const over = (top: string, alpha: number, under: string): string =>
  `#${[1, 3, 5]
    .map((start) =>
      [top, under].map((hex) =>
        Number.parseInt(hex.slice(start, start + 2), 16),
      ),
    )
    .map(([a, b]) => Math.round(a * alpha + b * (1 - alpha)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;

const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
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
    nativeTheme.inForcedColorsMode = false;
  });

  it('面の色は、画面の背景のトークンと同じにする', () => {
    expect(surfaceColor('page')).toBe(cssColor('background', [':root']));
    expect(surfaceColor('stage')).toBe(cssColor('stage', [':root']));
    nativeTheme.shouldUseDarkColors = true;
    expect(surfaceColor('page')).toBe(cssColor('background', ['.dark']));
    expect(surfaceColor('stage')).toBe(cssColor('stage', ['.dark']));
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
    nativeTheme.inForcedColorsMode = true;
    expect(surfaceEdge('page')).toBeNull();
    expect(surfaceEdge('stage')).toBeNull();
  });
});

/** 動かしている OS を差し替える。版は Windows だけが見る */
const runOn = (platform: 'darwin' | 'win32' | 'linux', version = '') => {
  vi.stubGlobal('process', {
    ...process,
    platform,
    getSystemVersion: () => version,
  });
};
const WINDOWS_10 = '10.0.19045';
const WINDOWS_11_21H2 = '10.0.22000';
const WINDOWS_11 = '10.0.26100';

describe('ガラスの地', () => {
  beforeEach(() => {
    runOn('darwin');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('OS がぼかせるときに一覧だけを、作るときから透かす', () => {
    expect(surfaceOptions('page')).toEqual({ vibrancy: 'hud' });
    expect(surfaceOptions('stage')).toEqual({ backgroundColor: '#0e0e10' });
    runOn('win32', WINDOWS_11);
    expect(surfaceOptions('page')).toEqual({ backgroundMaterial: 'acrylic' });
    expect(surfaceOptions('stage')).toEqual({ backgroundColor: '#0e0e10' });
  });

  it.each([
    { name: 'Windows 10', platform: 'win32', version: WINDOWS_10 },
    { name: 'Windows 11 21H2', platform: 'win32', version: WINDOWS_11_21H2 },
    { name: 'Linux', platform: 'linux', version: '6.8.0' },
  ] as const)('$name では不透明にする', ({ platform, version }) => {
    runOn(platform, version);
    expect(surfaceOptions('page')).toEqual({
      backgroundColor: surfaceColor('page'),
    });
  });

  it('透ける地と四角い角を、画面へ伝える', () => {
    expect(frameArguments('page')).toEqual([`${GLASS_ARGUMENT}vibrancy`]);
    expect(frameArguments('stage')).toEqual([]);
    runOn('win32', WINDOWS_11);
    expect(frameArguments('page')).toEqual([`${GLASS_ARGUMENT}acrylic`]);
    runOn('win32', WINDOWS_11_21H2);
    expect(frameArguments('page')).toEqual([]);
    runOn('win32', WINDOWS_10);
    expect(frameArguments('page')).toEqual([SQUARE_ARGUMENT]);
    expect(frameArguments('stage')).toEqual([SQUARE_ARGUMENT]);
  });

  const light = ['html[data-glass]', ':root'];
  const mac = ['html[data-glass].dark', '.dark'];
  const windows = [`html[data-glass='acrylic'].dark`, ...mac];
  /** ぼかす素材に、テーマの色を重ねた地の色 */
  const glass = (theme: string[], material: string): string => {
    const [tint] = cssNumbers('glass-tint', String.raw`(\d+)%`, theme);
    const ground = theme === windows ? 'glass-ground' : 'background';
    return over(cssColor(ground, theme), tint / 100, material);
  };

  // 素材の明るさは、macOS 26 の画面を撮って測った。文字が最も読みにくくなる、テーマと逆の色の背景での値
  it.each([
    { name: '明るいテーマ、真っ黒な背景', theme: light, material: '#707070' },
    {
      name: 'macOS の暗いテーマ、真っ白な背景',
      theme: mac,
      material: '#a0a0a0',
    },
    {
      name: 'Windows の暗いテーマ、真っ白な背景',
      theme: windows,
      material: '#a0a0a0',
    },
  ])('$name でも、地に載る色を読める濃さにする', ({ theme, material }) => {
    const color = (name: string) => cssColor(name, theme);
    const ground = glass(theme, material);
    // 検索欄の、ポインターを重ねたときの面（SearchCombobox.tsx）
    const field = over(color('foreground'), 0.08, ground);
    expect(contrast(color('foreground'), ground)).toBeGreaterThanOrEqual(5);
    expect(contrast(color('muted-foreground'), field)).toBeGreaterThanOrEqual(
      3,
    );
    expect(contrast(color('ring'), ground)).toBeGreaterThanOrEqual(3);
    // 操作バーのボタンの、ポインターを重ねたときの面（button.tsx の ghost）
    const hovered = over(color('foreground'), 0.06, ground);
    expect(contrast(color('success'), hovered)).toBeGreaterThanOrEqual(3);
    expect(contrast(color('destructive'), hovered)).toBeGreaterThanOrEqual(3);
  });

  // 素材の明るさは、それぞれの画面を撮って測った
  it.each([
    { name: 'macOS', theme: mac, material: '#121212' },
    { name: 'Windows', theme: windows, material: '#363637' },
  ])(
    '黒い背景では、$name のガラスを不透明な地より明るくしない',
    ({ theme, material }) => {
      expect(luminance(glass(theme, material))).toBeLessThanOrEqual(
        luminance(cssColor('background', theme)),
      );
    },
  );

  // OS は、窓のいちばん外の 1px に白を重ねる。濃さは macOS 26 の画面で測った。
  // 写真のウィンドウはいつも暗いので、OS が明るい外観でも暗い面のまま縁を見せる
  it.each([
    { name: '一覧、暗い外観', surface: 'background', edge: 0.2 },
    { name: '写真、明るい外観', surface: 'stage', edge: 0.1 },
  ])(
    '黒い背景でも、暗い窓の左右と下の縁が 3:1 を満たす（$name）',
    ({ surface, edge }) => {
      const [alpha] = cssNumbers('side-rim', String.raw`0 0% 100% / (\d+)%`, [
        '.dark',
      ]);
      const line = over('#ffffff', alpha / 100, cssColor(surface, ['.dark']));
      expect(
        contrast(over('#ffffff', edge, line), '#000000'),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(['background', 'stage'])(
    '黒い背景でも、Windows 10 の暗い窓（%s）の縁が 3:1 を満たす',
    (surface) => {
      const [alpha] = cssNumbers('square-rim', String.raw`0 0% 100% / (\d+)%`, [
        '.dark',
      ]);
      const line = over('#ffffff', alpha / 100, cssColor(surface, ['.dark']));
      expect(contrast(line, '#000000')).toBeGreaterThanOrEqual(3);
    },
  );

  it('角の丸みは、利用者の指定を上書きしない既定値として渡す', () => {
    roundWindowCorners();
    expect(systemPreferences.registerDefaults).toHaveBeenCalledWith({
      NSConvolutionOverride1: 26,
    });
    systemPreferences.registerDefaults.mockClear();
    runOn('win32', WINDOWS_11);
    roundWindowCorners();
    expect(systemPreferences.registerDefaults).not.toHaveBeenCalled();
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
    runOn('win32', WINDOWS_10);
    nativeTheme.shouldUseDarkColors = false;
    nativeTheme.inForcedColorsMode = false;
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

  it('選んだテーマを、アプリ全体の外観にも使う', () => {
    chooseTheme('dark');
    expect(nativeTheme.themeSource).toBe('dark');
    chooseTheme('light');
    expect(nativeTheme.themeSource).toBe('light');
  });

  it('macOS では、明るいテーマでもアプリ全体の外観を明るい側に固定しない', () => {
    runOn('darwin');
    chooseTheme('light');
    expect(nativeTheme.themeSource).toBe('system');
  });

  it('知らない値は無視する', () => {
    chooseTheme('dark');
    chooseTheme('sepia');
    expect(nativeTheme.themeSource).toBe('dark');
  });

  it('縁の色を選べない OS では、縁に触らない', () => {
    runOn('darwin');
    expect(openWindow('stage').setAccentColor).not.toHaveBeenCalled();
  });

  it('透かす地には不透明な色を塗らず、縁の色だけを選ぶ', () => {
    runOn('win32', WINDOWS_11);
    nativeTheme.shouldUseDarkColors = true;
    const window = openWindow('page');
    expect(window.setBackgroundColor).not.toHaveBeenCalled();
    expect(window.setAccentColor).toHaveBeenLastCalledWith('#5a5a62');
  });

  it('閉じたウィンドウは塗らない', () => {
    const window = openWindow('page');
    window.emit('closed');
    window.setBackgroundColor.mockClear();
    nativeTheme.emit('updated');
    expect(window.setBackgroundColor).not.toHaveBeenCalled();
  });
});
