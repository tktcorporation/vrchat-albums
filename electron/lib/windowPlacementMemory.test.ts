import { EventEmitter } from 'node:events';

import type { BrowserWindow } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const screen = await vi.hoisted(async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const second = { x: 1920, y: 0, width: 1280, height: 984 };
  return Object.assign(new Emitter(), {
    getDisplayMatching: ({ x }: { x: number }) => ({
      workArea: x >= second.x ? second : primary,
    }),
  });
});
vi.mock('electron', () => ({ screen }));

import { fitToDisplay, rememberPlacement } from './windowPlacementMemory';

const min = { width: 800, height: 600 };
const normal = { x: 100, y: 80, width: 1000, height: 700 };

/** 最大化・最小化・全画面の状態だけを持つウィンドウ */
const createWindow = () => {
  const state = {
    maximized: false,
    minimized: false,
    fullScreen: false,
    visible: false,
    bounds: normal,
  };
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: () => state.visible,
    isMinimized: () => state.minimized,
    isFullScreen: () => state.fullScreen,
    // OS と同じく、最小化や全画面の間は最大化とは答えない
    isMaximized: () => state.maximized && !state.minimized && !state.fullScreen,
    maximize: () => {
      state.maximized = true;
      window.emit('maximize');
    },
    unmaximize: () => {
      state.maximized = false;
      window.emit('unmaximize');
    },
    show: () => {
      state.visible = true;
      window.emit('show');
    },
    getBounds: () => state.bounds,
    getNormalBounds: () => state.bounds,
    setBounds: vi.fn(),
  });
  return { state, window, asWindow: window as unknown as BrowserWindow };
};

describe('rememberPlacement', () => {
  beforeEach(() => {
    screen.removeAllListeners();
  });

  it('最大化して閉じたウィンドウを、最初に表示するときに最大化する', () => {
    const { window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    expect(window.isMaximized()).toBe(false);
    window.show();
    expect(window.isMaximized()).toBe(true);
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it.each(['minimized', 'fullScreen'] as const)(
    '最大化から %s にして閉じても、最大化を覚える',
    (cover) => {
      const { state, window, asWindow } = createWindow();
      const read = rememberPlacement(asWindow, { maximized: false, min });
      window.show();
      window.maximize();
      state[cover] = true;
      expect(read().maximized).toBe(true);
    },
  );

  it('最大化から最小化にして閉じても、最大化する前の位置を覚える', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    window.maximize();
    // macOS は、最小化すると最大化した大きさを元の大きさとして答える
    state.minimized = true;
    state.bounds = { x: 0, y: 0, width: 1920, height: 1040 };
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it('最大化したウィンドウの辺をつかんで縮めたら、最大化を忘れる', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    window.maximize();
    // macOS は unmaximize を送らない
    state.maximized = false;
    window.emit('resized');
    state.minimized = true;
    expect(read().maximized).toBe(false);
  });

  it('表示する前に終了しても、前回の最大化を失わない', () => {
    const { asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    expect(read().maximized).toBe(true);
  });

  it('最大化を解いて閉じたら、次は最大化しない', () => {
    const { window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    window.show();
    window.unmaximize();
    expect(read().maximized).toBe(false);
  });

  it('画面の構成が変わると見える範囲へ寄せ、最大化の間は動かさない', () => {
    const { state, window, asWindow } = createWindow();
    rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    state.bounds = { ...normal, y: 900 };
    screen.emit('display-metrics-changed');
    expect(window.setBounds).toHaveBeenCalledWith({ ...normal, y: 340 });

    window.setBounds.mockClear();
    window.maximize();
    screen.emit('display-removed');
    expect(window.setBounds).not.toHaveBeenCalled();
  });

  it('閉じたら画面の構成の変化を受け取らない', () => {
    const { window, asWindow } = createWindow();
    rememberPlacement(asWindow, { maximized: false, min });
    window.emit('closed');
    expect(screen.listenerCount('display-metrics-changed')).toBe(0);
    expect(screen.listenerCount('display-removed')).toBe(0);
  });
});

it('2 台目の画面に置いていたウィンドウは、2 台目の画面に収める', () => {
  expect(
    fitToDisplay({ x: 2500, y: 100, width: 1000, height: 700 }, min),
  ).toEqual({ x: 2200, y: 100, width: 1000, height: 700 });
});
