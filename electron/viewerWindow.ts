import { type BrowserWindow, ipcMain, type Rectangle, screen } from 'electron';

import { createAppWindow, revealWindow } from './appWindow';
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
}

const MIN_SIZE = { width: 560, height: 420 } as const;
/** 初めて開くときの、画面の作業領域に対する大きさ */
const INITIAL_RATIO = 0.8;

/** 描画前の面の色。`src/index.css` の `--stage` に合わせ、開いた瞬間に白く光らないようにする */
const STAGE_COLOR = '#0e0e10';

let deps: ViewerWindowDeps | null = null;
let viewerWindow: BrowserWindow | null = null;
let session: string | null = null;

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
  if (saved?.maximized) {
    window.once('show', () => {
      window.maximize();
    });
  }
  const sendFullScreen = () => {
    window.webContents.send('viewer:fullscreen', window.isFullScreen());
  };
  window.on('enter-full-screen', sendFullScreen);
  window.on('leave-full-screen', sendFullScreen);
  window.on('close', () => {
    saveViewerWindowState();
  });
  window.once('closed', () => {
    viewerWindow = null;
    session = null;
  });
  return window;
};

/** 写真のウィンドウの位置と大きさを保存する。開いていなければ何もしない */
export const saveViewerWindowState = (): void => {
  if (!viewerWindow || viewerWindow.isDestroyed()) {
    return;
  }
  deps?.saveState({
    ...viewerWindow.getNormalBounds(),
    maximized: viewerWindow.isMaximized(),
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
    if (viewerWindow) {
      viewerWindow.webContents.send('viewer:session', session);
      revealWindow(viewerWindow);
      return;
    }
    viewerWindow = createViewerWindow(viewerDeps);
  });

  ipcMain.on('viewer:ready', (event) => {
    if (session !== null && event.sender === viewerWindow?.webContents) {
      event.sender.send('viewer:fullscreen', viewerWindow.isFullScreen());
      event.sender.send('viewer:session', session);
    }
  });

  ipcMain.on('viewer:set-fullscreen', (event, enabled: unknown) => {
    if (event.sender === viewerWindow?.webContents) {
      viewerWindow.setFullScreen(enabled === true);
    }
  });

  // 削除した写真を、もう一方のウィンドウの一覧からも消す
  ipcMain.on('viewer:photo-removed', (_event, photoId: unknown) => {
    viewerDeps
      .getMainWindow()
      ?.webContents.send('viewer:photo-removed', photoId);
  });
};
