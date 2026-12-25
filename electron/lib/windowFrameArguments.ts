/** ウィンドウの描き方を main から preload へ伝える起動引数（electron/windowSurface.ts が決める） */

/** ウィンドウの後ろをぼかして地に透かす、OS の素材。`acrylic` は Windows、`vibrancy` は macOS */
export type GlassMaterial = 'acrylic' | 'vibrancy';
/** 後ろに素材の名前を付けて渡す */
export const GLASS_ARGUMENT = '--window-glass=';
/** 角が四角く、縁の色も選べない（Windows 10） */
export const SQUARE_ARGUMENT = '--window-square';
