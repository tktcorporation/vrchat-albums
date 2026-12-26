/**
 * Electron の preload スクリプト。
 * Sentry の IPC 連携を有効化するため、`@sentry/electron/preload` を読み込む。
 */
import '@sentry/electron/preload';
import { contextBridge, ipcRenderer, webUtils } from 'electron';

import { exposeTrpcBridge } from './lib/trpcTransport/preload';
import { GLASS_ARGUMENT, SQUARE_ARGUMENT } from './lib/windowFrameArguments';

exposeTrpcBridge();

/** 決まったチャンネルの知らせだけを受け取る関数を作る。返す関数は、受け取りをやめるときに呼ぶ */
const listen =
  <T>(channel: string) =>
  (listener: (value: T) => void): (() => void) => {
    const handler = (_event: unknown, value: T) => listener(value);
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.off(channel, handler);
    };
  };

// 全画面の間は、窓の縁の光を消す（src/index.css）
listen<boolean>('window:fullscreen')((isFullScreen) => {
  document.documentElement.toggleAttribute('data-fullscreen', isFullScreen);
});

/**
 * ウィンドウの操作と、ドロップされたファイルの場所を調べるための API。
 * レンダラに任意の IPC 送受信を許さないよう、送信先チャンネルを固定した関数だけを公開する。
 * 受け手は electron/appWindow.ts（ウィンドウのボタン）、
 * electron/viewerWindow.ts（写真のウィンドウ）、electron/photoDrag.ts（外へのドラッグ）、electron/windowSurface.ts（テーマ）。
 */
const mainBridge = {
  /** ウィンドウの描き方（electron/windowSurface.ts）。src/index.html が最初の描画の前に読む */
  frame: {
    /** ぼかす素材の名前（GlassMaterial）。地が不透明なら無い */
    glass: process.argv
      .find((argument) => argument.startsWith(GLASS_ARGUMENT))
      ?.slice(GLASS_ARGUMENT.length),
    isSquare: process.argv.includes(SQUARE_ARGUMENT),
  },
  Minimize: () => {
    ipcRenderer.send('minimize');
  },
  Maximize: () => {
    ipcRenderer.send('maximize');
  },
  Close: () => {
    ipcRenderer.send('close');
  },
  /** 選んだテーマ（system / light / dark）を、OS が描くウィンドウの縁と、ぼかす素材にも使う */
  setTheme: (theme: string) => {
    ipcRenderer.send('theme', theme);
  },
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  /**
   * 預けたファイルを、アプリの外へドラッグで渡し始める（electron/photoDrag.ts）。
   *
   * @param dragId `vrchatPhoto.holdForDrag` が返した番号
   * @param image ポインターに付ける絵（PNG）
   * @param scale 絵の 1px が画面の何分の 1 か
   */
  startPhotoDrag: (dragId: string, image: Uint8Array, scale: number) => {
    ipcRenderer.send('photo-drag:start', dragId, image, scale);
  },
  /** 写真のウィンドウを開く。開いていれば中身を替える。形は `src/v2/viewer/session.ts` が決める */
  openViewer: (session: string) => {
    ipcRenderer.send('viewer:open', session);
  },
  /** 写真のウィンドウの準備ができたことを知らせる。続けて onViewerSession に見る写真が届く */
  viewerReady: () => {
    ipcRenderer.send('viewer:ready');
  },
  onViewerSession: listen<string>('viewer:session'),
  setViewerFullScreen: (enabled: boolean) => {
    ipcRenderer.send('viewer:set-fullscreen', enabled);
  },
  onViewerFullScreen: listen<boolean>('window:fullscreen'),
  /** 一覧から外した写真の ID。どのウィンドウで外しても、すべてのウィンドウに届く */
  onPhotosRemoved: listen<string[]>('photos-removed'),
};
contextBridge.exposeInMainWorld('Main', mainBridge);

declare global {
  interface Window {
    /** preload が無いブラウザ実行時は未定義になる */
    Main?: typeof mainBridge;
  }
}
