import { BrowserWindow, ipcMain, type Rectangle, screen } from 'electron';

import { createAppWindow, revealWindow } from './appWindow';
import { logger } from './lib/logger';
import type { ViewerWindowState } from './lib/settingsFile';
import { fitToWorkArea } from './lib/windowPlacement';

/**
 * 写真を大きく見るウィンドウ。1 つだけ開き、別の写真を選ぶと同じウィンドウの中身を替える。
 *
 * 何をどの順で見るかは、一覧の画面が JSON の文字列で渡す。main は中身を読まずに持ち、
 * 写真のウィンドウの読み込みが済んだとき（再読み込みの後も含む）に渡す。
 */
interface ViewerWindowDeps {
  readonly loadState: () => ViewerWindowState | undefined;
  readonly saveState: (state: ViewerWindowState) => void;
  readonly getMainWindow: () => BrowserWindow | null;
  /** アプリの終了の手順が始まっていなければ実行する */
  readonly whenRunning: (fn: () => void) => void;
}

const MIN_SIZE = { width: 560, height: 420 } as const;
/** 初めて開くときの、画面の作業領域に対する大きさ */
const INITIAL_RATIO = 0.8;

/** 描画前の面の色。`src/index.css` の `--stage` に合わせ、開いた瞬間に白く光らないようにする */
const STAGE_COLOR = '#0e0e10';

let deps: ViewerWindowDeps | null = null;
let viewerWindow: BrowserWindow | null = null;
let session: string | null = null;
/** 最後に最大化したままか。全画面や最小化の間に閉じたとき、その前の状態を保存するのに使う */
let isMaximized = false;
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
  isMaximized = saved?.maximized ?? false;
  const window = createAppWindow(
    {
      ...fitToWorkArea(
        bounds,
        screen.getDisplayMatching(bounds).workArea,
        MIN_SIZE,
      ),
      minWidth: MIN_SIZE.width,
      minHeight: MIN_SIZE.height,
      backgroundColor: STAGE_COLOR,
    },
    'viewer',
  );
  // 閉じる・最小化・最大化のボタンは画面が描く。macOS の信号ボタンが題名に重ならないように隠す
  if (process.platform === 'darwin') {
    window.setWindowButtonVisibility(false);
  } else {
    // 既定のメニューの Ctrl+R（再読み込み）や Ctrl+0（ページの拡大率）が、写真の操作と重ならないようにする
    window.removeMenu();
  }
  if (isMaximized) {
    window.once('show', () => {
      window.maximize();
    });
  }
  const sendFullScreen = () => {
    window.webContents.send('viewer:fullscreen', window.isFullScreen());
  };
  window.on('enter-full-screen', sendFullScreen);
  window.on('leave-full-screen', sendFullScreen);
  window.on('maximize', () => {
    isMaximized = true;
  });
  window.on('unmaximize', () => {
    isMaximized = false;
  });
  // モニターを外したり解像度を変えたりしたら、見える範囲へ寄せる
  const keepVisible = () => {
    if (
      !window.isDestroyed() &&
      !window.isFullScreen() &&
      !window.isMinimized() &&
      !window.isMaximized()
    ) {
      const current = window.getBounds();
      window.setBounds(
        fitToWorkArea(
          current,
          screen.getDisplayMatching(current).workArea,
          MIN_SIZE,
        ),
      );
    }
  };
  screen.on('display-metrics-changed', keepVisible);
  screen.on('display-removed', keepVisible);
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
    screen.off('display-metrics-changed', keepVisible);
    screen.off('display-removed', keepVisible);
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
  if (!viewerWindow || viewerWindow.isDestroyed()) {
    return;
  }
  const isCovered = viewerWindow.isFullScreen() || viewerWindow.isMinimized();
  deps?.saveState({
    ...viewerWindow.getNormalBounds(),
    maximized: isCovered ? isMaximized : viewerWindow.isMaximized(),
  });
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
