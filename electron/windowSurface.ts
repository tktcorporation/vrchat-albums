import {
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  ipcMain,
  nativeTheme,
  systemPreferences,
} from 'electron';
import { match } from 'ts-pattern';
import { z } from 'zod';

import {
  GLASS_ARGUMENT,
  type GlassMaterial,
  SQUARE_ARGUMENT,
} from './lib/windowFrameArguments';

/**
 * ウィンドウの面の色と、OS が描く縁の色。
 *
 * 縁・影・角丸は OS に描かせる。最大化や画面の端への吸着のときの形まで、ほかのアプリと同じに揃うため。
 * `transparent: true` にすると、Windows は縁・影・角丸のどれも描かなくなるので使わない。
 */

/** `page` はアプリのテーマに従う面、`stage` は写真を見せるいつも暗い面 */
export type WindowSurface = 'page' | 'stage';

/** 描画前や、大きさを変える間に見える色。`src/index.css` の `--background` と `--stage` に合わせる */
const PAGE_LIGHT = '#ffffff';
const PAGE_DARK = '#141415';
const STAGE = '#0e0e10';

/**
 * 暗い面の縁。Windows 11 の既定の縁は黒い背景の上で #2f2f2f まで沈むので、
 * 黒に対して 3:1 を満たす明るさにする。ウィンドウの縁の色を選べるのは Windows 11 だけで、
 * それより古い Windows と macOS では OS の既定の縁になる。
 */
const DARK_EDGE = '#5a5a62';

const ThemeSchema = z.enum(['system', 'light', 'dark']);
/** 設定で選んだテーマ。画面が持つので、起動した画面から届くまでは OS に合わせる */
let theme: z.infer<typeof ThemeSchema> = 'system';

const isDark = (surface: WindowSurface): boolean =>
  surface === 'stage' ||
  match(theme)
    .with('light', () => false)
    .with('dark', () => true)
    .with('system', () => nativeTheme.shouldUseDarkColors)
    .exhaustive();

export const surfaceColor = (surface: WindowSurface): string => {
  if (surface === 'stage') {
    return STAGE;
  }
  return isDark(surface) ? PAGE_DARK : PAGE_LIGHT;
};

/** 縁の色。null は OS の既定。コントラスト テーマでは、利用者が選んだ色を残す */
export const surfaceEdge = (surface: WindowSurface): string | null =>
  isDark(surface) && !nativeTheme.inForcedColorsMode ? DARK_EDGE : null;

/** Windows のビルド番号。11 からは、OS が角を丸め、縁の色を選べる */
const WINDOWS_11 = 22_000;
/** ウィンドウの後ろをぼかす素材を選べる、最初の Windows 11（22H2） */
const WINDOWS_11_22H2 = 22_621;
const windowsBuild = (): number =>
  Number(process.getSystemVersion().split('.')[2]);

/**
 * 一覧の地に、ウィンドウの後ろをぼかして透かす素材。null なら不透明にする。
 *
 * ぼかすのは OS で、画面は色を一枚だけ重ねる（`src/index.css` の `--glass-tint`）。
 * ほかのウィンドウに切り替えると、OS が不透明な面に替える。
 */
const glassMaterial = (surface: WindowSurface): GlassMaterial | null =>
  surface === 'page'
    ? match(process.platform)
        .with('darwin', () => 'vibrancy' as const)
        .with('win32', () =>
          windowsBuild() >= WINDOWS_11_22H2 ? ('acrylic' as const) : null,
        )
        .otherwise(() => null)
    : null;

/**
 * ウィンドウを作るときの地。
 *
 * 透かす指定は作るときに渡す。不透明で作ってから透かすと、前に描いた画面が透けた所に残る。
 */
export const surfaceOptions = (
  surface: WindowSurface,
): BrowserWindowConstructorOptions =>
  match(glassMaterial(surface))
    .with('vibrancy', () => ({ vibrancy: 'hud' as const }))
    .with('acrylic', () => ({ backgroundMaterial: 'acrylic' as const }))
    .with(null, () => ({ backgroundColor: surfaceColor(surface) }))
    .exhaustive();

/** ウィンドウの描き方のうち、画面が最初の描画から合わせるもの。preload が受け取る */
export const frameArguments = (surface: WindowSurface): string[] => {
  const glass = glassMaterial(surface);
  return [
    ...(glass ? [`${GLASS_ARGUMENT}${glass}`] : []),
    ...(process.platform === 'win32' && windowsBuild() < WINDOWS_11
      ? [SQUARE_ARGUMENT]
      : []),
  ];
};

/**
 * macOS のウィンドウの角の丸み（pt）。操作バーを持つ Finder などと同じにする。
 * 何も指定しないと、操作バーを OS の部品で作っていないウィンドウは 16pt になる。
 */
const CORNER_RADIUS = 26;

/** 開いているウィンドウの塗り直し */
const painters = new Set<() => void>();
const repaint = (): void => {
  for (const paint of painters) {
    paint();
  }
};

/** ウィンドウの面と縁を塗り、テーマが変わるたびに塗り直す */
export const followTheme = (
  window: BrowserWindow,
  surface: WindowSurface,
): void => {
  const paint = (): void => {
    if (!glassMaterial(surface)) {
      window.setBackgroundColor(surfaceColor(surface));
    }
    if (process.platform === 'win32') {
      window.setAccentColor(surfaceEdge(surface));
    }
  };
  paint();
  painters.add(paint);
  window.once('closed', () => {
    painters.delete(paint);
  });
};

/**
 * macOS のウィンドウの角を丸くする。最初のウィンドウを作る前に呼ぶ。
 *
 * AppKit が読む非公開の設定なので、対応しない版では OS の既定の丸みのままになる。
 * アプリの中だけの既定値として渡し、利用者が OS 全体に指定した丸みを上書きしない。
 */
export const roundWindowCorners = (): void => {
  if (process.platform === 'darwin') {
    systemPreferences.registerDefaults({
      NSConvolutionOverride1: CORNER_RADIUS,
    });
  }
};

/** テーマの変化を受け取り、ウィンドウの面と縁に反映する。起動時に 1 度だけ呼ぶ */
export const registerThemeSource = (): void => {
  nativeTheme.on('updated', repaint);
  ipcMain.on('theme', (_event, value: unknown) => {
    const parsed = ThemeSchema.safeParse(value);
    if (!parsed.success) {
      return;
    }
    theme = parsed.data;
    // OS の縁とぼかす素材の明るさは、アプリの外観で決まる。
    // macOS は、暗い外観のアプリのウィンドウにだけ明るい縁を描く。外観はアプリ全体で 1 つなので、
    // 明るいテーマでも 'light' にはせず、いつも暗い写真のウィンドウから縁を奪わないようにする
    nativeTheme.themeSource =
      process.platform === 'darwin' && theme === 'light' ? 'system' : theme;
    repaint();
  });
};
