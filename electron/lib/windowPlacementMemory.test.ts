import { EventEmitter } from 'node:events';

import type { BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

/** 位置と、最大化・最小化・全画面の状態だけを持つウィンドウ */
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
      state.bounds = workArea;
      window.emit('resize');
      window.emit('maximize');
    },
    unmaximize: () => {
      state.maximized = false;
      state.bounds = normal;
      window.emit('resize');
      window.emit('unmaximize');
    },
    show: () => {
      state.visible = true;
      window.emit('show');
    },
    getBounds: () => state.bounds,
    // macOS では、最小化などを挟むと最大化した大きさが返る。最も悪い場合として、いつも今の大きさを返す
    getNormalBounds: () => state.bounds,
    setBounds: vi.fn(),
  });
  /** 利用者が動かし終えて、しばらく経つ */
  const dragTo = (bounds: typeof normal) => {
    state.maximized = false;
    state.bounds = bounds;
    window.emit('move');
    window.emit('resize');
    vi.advanceTimersByTime(1000);
  };
  return {
    state,
    window,
    dragTo,
    asWindow: window as unknown as BrowserWindow,
  };
};

describe('rememberPlacement', () => {
  beforeEach(() => {
    // 最大化した大きさが getNormalBounds から返りうる macOS を、最も悪い場合として既定にする
    vi.stubGlobal('process', { ...process, platform: 'darwin' });
    vi.useFakeTimers();
    screen.removeAllListeners();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('最大化して閉じたウィンドウを最初に表示するときに最大化し、最大化する前の位置も覚え続ける', () => {
    const { window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    expect(window.isMaximized()).toBe(false);
    window.show();
    expect(window.isMaximized()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it.each(['minimized', 'fullScreen'] as const)(
    '最大化から %s にして閉じても、最大化と、その前の位置を覚える',
    (cover) => {
      const { state, window, dragTo, asWindow } = createWindow();
      const read = rememberPlacement(asWindow, { maximized: false, min });
      window.show();
      const moved = { ...normal, x: 300 };
      dragTo(moved);
      window.maximize();
      vi.advanceTimersByTime(1000);
      state[cover] = true;
      expect(read()).toEqual({ ...moved, maximized: true });
      state[cover] = false;
      expect(read()).toEqual({ ...moved, maximized: true });
    },
  );

  it('最大化や、その解除の直後に最小化して閉じても、最後の状態を覚える', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    window.maximize();
    state.minimized = true;
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...normal, maximized: true });

    state.minimized = false;
    window.unmaximize();
    state.minimized = true;
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...normal, maximized: false });
  });

  it('動かした直後に最小化して閉じても、動かした先の位置を覚える', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    const moved = { ...normal, x: 300 };
    state.bounds = moved;
    window.emit('move');
    vi.advanceTimersByTime(100);
    state.minimized = true;
    window.emit('minimize');
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...moved, maximized: false });
  });

  it('画面の端へ寄せたウィンドウを最小化して閉じても、寄せた位置を覚える', () => {
    const { state, window, dragTo, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    const snapped = { x: 0, y: 0, width: 960, height: 1040 };
    dragTo(snapped);
    // Windows は、最小化している間は寄せる前の位置を返す
    state.minimized = true;
    state.bounds = normal;
    window.emit('move');
    window.emit('minimize');
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...snapped, maximized: false });
  });

  it('最大化した直後に最小化しても、最大化した大きさを元の大きさとして覚えない', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    window.maximize();
    state.minimized = true;
    window.emit('minimize');
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it('Windows では、最大化した直後に OS が答える元の位置と大きさを覚える', () => {
    vi.stubGlobal('process', { ...process, platform: 'win32' });
    const { state, window, asWindow } = createWindow();
    window.show();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    state.bounds = { ...normal, x: 400, y: 0 };
    window.emit('move');
    // 上端へ引きずって最大化すると、Windows が覚えているのは、途中の位置ではなく引きずる前の位置になる
    const restored = { ...normal, x: 260 };
    window.getNormalBounds = () => restored;
    window.maximize();
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...restored, maximized: true });

    // 最大化から全画面へ移るときにも maximize が届き、最大化した大きさが元の大きさとして返る
    state.fullScreen = true;
    window.getNormalBounds = () => workArea;
    window.emit('maximize');
    expect(read()).toEqual({ ...restored, maximized: true });
  });

  it('最大化から全画面や最小化へ移るときの解除の知らせでは、最大化を忘れない', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    window.show();
    vi.advanceTimersByTime(1000);
    state.fullScreen = true;
    window.emit('unmaximize');
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it('最大化へ変わる途中の大きさを覚えない', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: false, min });
    window.show();
    state.bounds = { x: 50, y: 40, width: 1500, height: 900 };
    window.emit('resize');
    vi.advanceTimersByTime(16);
    window.maximize();
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it('最大化したまま 2 台目の画面へ移したら、2 台目の画面の中の位置を覚える', () => {
    const { state, window, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    window.show();
    state.bounds = { x: 1920, y: 0, width: 1280, height: 984 };
    window.emit('move');
    vi.advanceTimersByTime(1000);
    expect(read()).toEqual({ ...normal, x: 1920, maximized: true });
  });

  it('表示する前に終了しても、前回の状態を失わない', () => {
    const { asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    expect(read()).toEqual({ ...normal, maximized: true });
  });

  it('最大化したウィンドウを動かして元の大きさに戻したら、最小化から閉じても最大化しない', () => {
    const { state, window, dragTo, asWindow } = createWindow();
    const read = rememberPlacement(asWindow, { maximized: true, min });
    window.show();
    const moved = { ...normal, y: 200 };
    dragTo(moved);
    state.minimized = true;
    expect(read()).toEqual({ ...moved, maximized: false });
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
