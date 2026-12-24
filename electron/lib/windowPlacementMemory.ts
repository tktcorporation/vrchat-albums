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

/** 動きが止まってから、位置と大きさを覚えるまでの時間。最大化や全画面へ変わる途中の大きさを覚えない */
const SETTLE_MS = 300;

/**
 * ウィンドウの位置・大きさ・最大化を、前回の続きにする。
 *
 * 最大化は、最初に表示するときに戻す。モニターを外したり解像度を変えたりしたら、見える範囲へ寄せる。
 *
 * 最大化する前の位置と大きさは、動かすたびに自分で覚える。macOS では、最小化や、OS のボタンでの全画面を
 * 挟むと、getNormalBounds が最大化した大きさや起動時の位置を返すため。
 *
 * @returns 次に開くときのために保存する状態を返す関数
 */
export const rememberPlacement = (
  window: BrowserWindow,
  { maximized, min }: { readonly maximized: boolean; readonly min: Size },
): (() => WindowState) => {
  const isCovered = (): boolean =>
    window.isFullScreen() || window.isMinimized();

  let state: WindowState = { ...window.getNormalBounds(), maximized };
  const observe = (): void => {
    // 隠れている間や全画面の間は、最大化していたかを OS から読めない
    if (window.isDestroyed() || !window.isVisible() || isCovered()) {
      return;
    }
    // 最大化したまま別の画面へ移したら、覚えている位置もその画面へ移す
    state = window.isMaximized()
      ? {
          ...fitToWorkArea(
            state,
            screen.getDisplayMatching(window.getBounds()).workArea,
            min,
          ),
          maximized: true,
        }
      : { ...window.getNormalBounds(), maximized: false };
  };
  let settle: ReturnType<typeof setTimeout> | undefined;
  const observeWhenSettled = (): void => {
    clearTimeout(settle);
    settle = setTimeout(observe, SETTLE_MS);
  };
  window.on('move', observeWhenSettled);
  window.on('resize', observeWhenSettled);
  // 動きが止まる前に最小化されることもあるので、最大化したかどうかは待たずに覚える
  window.on('maximize', () => {
    state = { ...state, maximized: true };
  });
  window.on('unmaximize', () => {
    if (!isCovered()) {
      state = { ...state, maximized: false };
    }
  });
  // 最大化していなければ、最小化した直後の getNormalBounds はどの OS でも最小化する前の位置を返す
  window.on('minimize', () => {
    if (!state.maximized && !window.isFullScreen()) {
      state = { ...window.getNormalBounds(), maximized: false };
    }
  });

  if (maximized) {
    window.once('show', () => {
      window.maximize();
    });
  }

  const keepVisible = (): void => {
    // 最大化や全画面のウィンドウは OS が画面に合わせる。位置を決め直すと、その状態が解けてしまう
    if (!window.isDestroyed() && !isCovered() && !window.isMaximized()) {
      window.setBounds(fitToDisplay(window.getBounds(), min));
    }
  };
  screen.on('display-metrics-changed', keepVisible);
  screen.on('display-removed', keepVisible);
  window.once('closed', () => {
    clearTimeout(settle);
    screen.off('display-metrics-changed', keepVisible);
    screen.off('display-removed', keepVisible);
  });

  return () => {
    observe();
    return state;
  };
};
