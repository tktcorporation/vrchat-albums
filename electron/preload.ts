/**
 * Electron の preload スクリプト。
 * Sentry の IPC 連携を有効化するため、`@sentry/electron/preload` を読み込む。
 */
import '@sentry/electron/preload';
import { contextBridge, ipcRenderer, webUtils } from 'electron';

import { exposeTrpcBridge } from './lib/trpcTransport/preload';

exposeTrpcBridge();

/**
 * ウィンドウ操作ボタン（AppHeader）と、ドロップされたファイルの場所を調べるための API。
 * レンダラに任意の IPC 送受信を許さないよう、送信先チャンネルを固定した関数だけを公開する。
 * 受け手は electron/electronUtil.ts の ipcMain.on('minimize' | 'maximize' | 'close')。
 */
const mainBridge = {
  Minimize: () => {
    ipcRenderer.send('minimize');
  },
  Maximize: () => {
    ipcRenderer.send('maximize');
  },
  Close: () => {
    ipcRenderer.send('close');
  },
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
};
contextBridge.exposeInMainWorld('Main', mainBridge);

declare global {
  interface Window {
    /** preload が無いブラウザ実行時は未定義になる */
    Main?: typeof mainBridge;
  }
}
