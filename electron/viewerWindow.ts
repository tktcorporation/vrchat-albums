import { BrowserWindow, ipcMain, type Rectangle, screen } from 'electron';

import { createAppWindow, revealWindow } from './appWindow';
import { logger } from './lib/logger';
import type { WindowState } from './lib/settingsFile';
import { fitToDisplay, rememberPlacement } from './lib/windowPlacementMemory';

/**
 * 写真を大きく見るウィンドウ。1 つだけ開き、別の写真を選ぶと同じウィンドウの中身を替える。
 *
 * 何をどの順で見るかは、一覧の画面が JSON の文字列で渡す。main は中身を読まずに持ち、
 * 写真のウィンドウの読み込みが済んだとき（再読み込みの後も含む）に渡す。
 */
interface ViewerWindowDeps {
  readonly loadState: () => WindowState | undefined;
  readonly saveState: (state: WindowState) => void;
  readonly getMainWindow: () => BrowserWindow | null;
  /** アプリの終了の手順が始まっていなければ実行する */
  readonly whenRunning: (fn: () => void) => void;
}

const MIN_SIZE = { width: 560, height: 420 } as const;
/** 初めて開くときの、画面の作業領域に対する大きさ */
const INITIAL_RATIO = 0.8;

let deps: ViewerWindowDeps | null = null;
let viewerWindow: BrowserWindow | null = null;
let session: string | null = null;
/** 次に開くときのために保存する状態を読む */
let readState: (() => WindowState) | null = null;
/** 閉じ始めてから閉じ終わるまでの間か。`reopen` は、その間に別の写真を頼まれたか */
let closing: { reopen: boolean } | null = null;
/** 起動してからゴミ箱へ移した写真。画面を読み込み直しても、`session` の中の消した写真を出さない */
const removedPhotoIds: string[] = [];

const initialBounds = (mainWindow: BrowserWindow | null): Rectangle => {
  const { workArea } = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const width = Math.round(workArea.width * INITIAL_RATIO);
  const height = Math.round(workArea.height * INITIAL_RATIO);
  return {
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
  };
};

const createViewerWindow = ({
  loadState,
  getMainWindow,
}: ViewerWindowDeps): BrowserWindow => {
  const saved = loadState();
  const bounds = saved ?? initialBounds(getMainWindow());
  const window = createAppWindow(
    {
      ...fitToDisplay(bounds, MIN_SIZE),
      minWidth: MIN_SIZE.width,
      minHeight: MIN_SIZE.height,
    },
    'stage',
    'viewer',
  );
  readState = rememberPlacement(window, {
    maximized: saved?.maximized ?? false,
    min: MIN_SIZE,
  });
  // 閉じる・最小化・最大化のボタンは画面が描く。macOS の信号ボタンが題名に重ならないように隠す
  if (process.platform === 'darwin') {
    window.setWindowButtonVisibility(false);
  } else {
    // 既定のメニューの Ctrl+R（再読み込み）や Ctrl+0（ページの拡大率）が、写真の操作と重ならないようにする
    window.removeMenu();
  }
  const sendFullScreen = () => {
    window.webContents.send('viewer:fullscreen', window.isFullScreen());
  };
  window.on('enter-full-screen', sendFullScreen);
  window.on('leave-full-screen', sendFullScreen);
  window.on('close', () => {
    closing = { reopen: false };
    saveViewerWindowState();
  });
  // 画面のプロセスが落ちると何も出せなくなるので、閉じて次に開けるようにする
  window.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit' && !window.isDestroyed()) {
      logger.error({ message: `Viewer window crashed: ${reason}` });
      window.destroy();
    }
  });
  window.once('closed', () => {
    viewerWindow = null;
    const shouldReopen = closing?.reopen ?? false;
    closing = null;
    if (shouldReopen) {
      openViewerWindow();
    } else {
      session = null;
    }
  });
  return window;
};

/** `session` の写真を見せる。終了の手順の間は開かない */
const openViewerWindow = (): void => {
  deps?.whenRunning(() => {
    if (closing) {
      closing.reopen = true;
    } else if (viewerWindow) {
      viewerWindow.webContents.send('viewer:session', session);
      revealWindow(viewerWindow);
    } else if (deps) {
      viewerWindow = createViewerWindow(deps);
    }
  });
};

/** 写真をゴミ箱へ移したことを、開いているすべてのウィンドウに知らせる */
export const announcePhotoRemoved = (photoId: string): void => {
  removedPhotoIds.push(photoId);
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('photos-removed', [photoId]);
  }
};

/** 写真のウィンドウの位置と大きさを保存する。開いていなければ何もしない */
export const saveViewerWindowState = (): void => {
  if (viewerWindow && !viewerWindow.isDestroyed() && readState) {
    deps?.saveState(readState());
  }
};

export const closeViewerWindow = (): void => {
  if (viewerWindow && !viewerWindow.isDestroyed()) {
    viewerWindow.close();
  }
};

/** 画面からの依頼を受け付ける。起動時に 1 度だけ呼ぶ */
export const registerViewerWindow = (viewerDeps: ViewerWindowDeps): void => {
  deps = viewerDeps;

  ipcMain.on('viewer:open', (_event, next: unknown) => {
    if (typeof next !== 'string') {
      return;
    }
    session = next;
    openViewerWindow();
  });

  ipcMain.on('viewer:ready', (event) => {
    if (session !== null && event.sender === viewerWindow?.webContents) {
      event.sender.send('viewer:fullscreen', viewerWindow.isFullScreen());
      event.sender.send('photos-removed', removedPhotoIds);
      event.sender.send('viewer:session', session);
    }
  });

  ipcMain.on('viewer:set-fullscreen', (event, enabled: unknown) => {
    if (event.sender === viewerWindow?.webContents) {
      viewerWindow.setFullScreen(enabled === true);
    }
  });
};
