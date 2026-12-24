import { type BrowserWindow, ipcMain, nativeTheme } from 'electron';
import { z } from 'zod';

/**
 * ウィンドウの面の色と、OS が描く縁の色。
 *
 * 縁・影・角丸は OS に描かせる。最大化、画面の端への吸着、非アクティブのときの見え方まで、
 * ほかのアプリと同じに揃うため。`transparent: true` にすると、Windows は枠の無い窓として扱い、
 * 縁・影・角丸のどれも描かず、端への吸着もできなくなるので使わない。
 */

/** `page` はアプリのテーマに従う面、`stage` は写真を見せるいつも暗い面 */
export type WindowSurface = 'page' | 'stage';

/** 描画前や、大きさを変える間に見える色。`src/index.css` の `--background` と `--stage` に合わせる */
const PAGE_LIGHT = '#ffffff';
const PAGE_DARK = '#141415';
const STAGE = '#0e0e10';

/**
 * 暗い面の縁。Windows 11 の既定の縁は黒い背景の上で #2f2f2f まで沈むので、
 * 黒に対して 3:1 を満たす明るさにする。明るい面と macOS は、OS の既定の縁で見分けられる。
 */
const DARK_EDGE = '#5a5a62';

const isDark = (surface: WindowSurface): boolean =>
  surface === 'stage' || nativeTheme.shouldUseDarkColors;

export const surfaceColor = (surface: WindowSurface): string => {
  if (surface === 'stage') {
    return STAGE;
  }
  return isDark(surface) ? PAGE_DARK : PAGE_LIGHT;
};

/** 縁の色。null は OS の既定。コントラスト テーマでは、利用者が選んだ色を残す */
export const surfaceEdge = (surface: WindowSurface): string | null =>
  isDark(surface) && !nativeTheme.shouldUseHighContrastColors
    ? DARK_EDGE
    : null;

/** ウィンドウの面と縁を、テーマが変わるたびに塗り直す */
export const followTheme = (
  window: BrowserWindow,
  surface: WindowSurface,
): void => {
  const paint = (): void => {
    window.setBackgroundColor(surfaceColor(surface));
    // 縁の色を変えられるのは Windows 11 だけ。それより古い Windows では何も起きない
    if (process.platform === 'win32') {
      window.setAccentColor(surfaceEdge(surface));
    }
  };
  paint();
  nativeTheme.on('updated', paint);
  window.once('closed', () => {
    nativeTheme.off('updated', paint);
  });
};

const ThemeSchema = z.enum(['system', 'light', 'dark']);

/**
 * 設定で選んだテーマを OS の描く縁にも使う。テーマは画面が持つので、画面から受け取る。
 * 起動時に 1 度だけ呼ぶ。
 */
export const registerThemeSource = (): void => {
  ipcMain.on('theme', (_event, theme: unknown) => {
    const parsed = ThemeSchema.safeParse(theme);
    if (parsed.success) {
      nativeTheme.themeSource = parsed.data;
    }
  });
};
