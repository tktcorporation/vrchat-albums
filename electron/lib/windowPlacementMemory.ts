import { type BrowserWindow, type Rectangle, screen } from 'electron';

import type { WindowState } from './settingsFile';
import { fitToWorkArea } from './windowPlacement';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** 覚えていた位置と大きさを、それが一番広く重なる画面に収める */
export const fitToDisplay = (bounds: Rectangle, min: Size): Rectangle =>
  fitToWorkArea(bounds, screen.getDisplayMatching(bounds).workArea, min);

/**
 * ウィンドウの位置・大きさ・最大化を、前回の続きにする。
 *
 * 最大化は、最初に表示するときに戻す。モニターを外したり解像度を変えたりしたら、見える範囲へ寄せる。
 *
 * @returns 次に開くときのために保存する状態を返す関数
 */
export const rememberPlacement = (
  window: BrowserWindow,
  { maximized, min }: { readonly maximized: boolean; readonly min: Size },
): (() => WindowState) => {
  const isCovered = (): boolean =>
    window.isFullScreen() || window.isMinimized();

  // 全画面や最小化の間は、最大化していたことも、macOS では最大化する前の位置も OS から読めない。
  // 最大化したときに両方を覚えておく
  let isMaximized = maximized;
  let boundsBeforeMaximize: Rectangle | null = null;
  if (maximized) {
    window.once('show', () => {
      window.maximize();
    });
  }
  window.on('maximize', () => {
    isMaximized = true;
    boundsBeforeMaximize = window.getNormalBounds();
  });
  window.on('unmaximize', () => {
    isMaximized = false;
  });
  // macOS は、最大化したウィンドウの辺をつかんで縮めても unmaximize を送らない
  window.on('resized', () => {
    if (!isCovered()) {
      isMaximized = window.isMaximized();
    }
  });

  const keepVisible = (): void => {
    // 最大化や全画面のウィンドウは OS が画面に合わせる。位置を決め直すと、その状態が解けてしまう
    if (!window.isDestroyed() && !isCovered() && !window.isMaximized()) {
      window.setBounds(fitToDisplay(window.getBounds(), min));
    }
  };
  screen.on('display-metrics-changed', keepVisible);
  screen.on('display-removed', keepVisible);
  window.once('closed', () => {
    screen.off('display-metrics-changed', keepVisible);
    screen.off('display-removed', keepVisible);
  });

  return () => {
    if (isCovered() || !window.isVisible()) {
      const bounds = isMaximized ? boundsBeforeMaximize : null;
      return {
        ...(bounds ?? window.getNormalBounds()),
        maximized: isMaximized,
      };
    }
    // 最大化したウィンドウの getBounds は、Windows では画面の外へはみ出した値になる
    return { ...window.getNormalBounds(), maximized: window.isMaximized() };
  };
};
