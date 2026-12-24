// Native
import { join } from 'node:path';

import { Effect, Result } from 'effect';
// Packages
import { app, type BrowserWindow, Menu, screen, shell, Tray } from 'electron';
import { match } from 'ts-pattern';

import { createAppWindow } from './appWindow';
import { logger } from './lib/logger';
import { pathExistsAsync } from './lib/pathExists';
import type { WindowState } from './lib/settingsFile';
import { fitToWorkArea } from './lib/windowPlacement';
import { closeViewerWindow, saveViewerWindowState } from './viewerWindow';

/**
 * ウィンドウの位置と大きさの保存先。
 *
 * 設定ファイルを書くのは処理本体だけなので、main は読み出しと、処理本体への保存の依頼を受け取る。
 * 組み立ては `electron/index.ts` が行う。
 */
interface WindowBoundsStore {
  readonly load: () => WindowState | undefined;
  readonly save: (bounds: WindowState) => void;
}

let windowBoundsStore: WindowBoundsStore | null = null;

const WINDOW_CONFIG = {
  DEFAULT_WIDTH: 1024,
  DEFAULT_HEIGHT: 768,
  MIN_WIDTH: 800,
  MIN_HEIGHT: 600,
} as const;

type DisplayMetricsError =
  | { code: 'WINDOW_DESTROYED'; message: string }
  | { code: 'BOUNDS_ADJUSTMENT_FAILED'; message: string };

/**
 * メインウィンドウを生成するヘルパー関数。
 * 既存のウィンドウがなければ初期サイズで作成する。
 */
function createWindow(): BrowserWindow {
  if (!windowBoundsStore) {
    throw new Error('windowBoundsStore not initialized in electronUtil');
  }
  const savedBounds = windowBoundsStore.load();

  const placement = savedBounds
    ? fitToWorkArea(savedBounds, screen.getPrimaryDisplay().workArea, {
        width: WINDOW_CONFIG.MIN_WIDTH,
        height: WINDOW_CONFIG.MIN_HEIGHT,
      })
    : {
        width: WINDOW_CONFIG.DEFAULT_WIDTH,
        height: WINDOW_CONFIG.DEFAULT_HEIGHT,
      };

  const mainWindow = createAppWindow(
    {
      ...placement,
      minWidth: WINDOW_CONFIG.MIN_WIDTH,
      minHeight: WINDOW_CONFIG.MIN_HEIGHT,
    },
    'page',
  );
  if (savedBounds?.maximized) {
    mainWindow.once('show', () => {
      mainWindow.maximize();
    });
  }

  // ウィンドウの状態を保存
  mainWindow.on('close', () => {
    saveWindowBounds(mainWindow);
  });

  // ディスプレイ構成が変更された時のハンドリング
  const displayMetricsChangedHandler = (): Effect.Effect<
    void,
    DisplayMetricsError
  > => {
    // ウィンドウが破棄されているかチェック
    if (!mainWindow || mainWindow.isDestroyed()) {
      return Effect.fail({
        code: 'WINDOW_DESTROYED' as const,
        message: 'Window has been destroyed',
      });
    }

    return Effect.try({
      try: () => {
        // 最大化や全画面のウィンドウは OS が画面に合わせる。位置を決め直すと、その状態が解けてしまう
        if (
          mainWindow.isMaximized() ||
          mainWindow.isFullScreen() ||
          mainWindow.isMinimized()
        ) {
          return;
        }
        const currentBounds = mainWindow.getBounds();
        const currentDisplay = screen.getDisplayNearestPoint({
          x: currentBounds.x,
          y: currentBounds.y,
        });

        // ウィンドウが表示可能な領域に収まるように調整
        const adjustedBounds = {
          width: Math.min(
            currentBounds.width,
            currentDisplay.workAreaSize.width,
          ),
          height: Math.min(
            currentBounds.height,
            currentDisplay.workAreaSize.height,
          ),
          x: Math.max(
            currentDisplay.workArea.x, // Ensure x is within workArea.x
            Math.min(
              currentBounds.x,
              currentDisplay.workArea.x +
                currentDisplay.workAreaSize.width -
                currentBounds.width,
            ),
          ),
          y: Math.max(
            currentDisplay.workArea.y, // Ensure y is within workArea.y
            Math.min(
              currentBounds.y,
              currentDisplay.workArea.y +
                currentDisplay.workAreaSize.height -
                currentBounds.height,
            ),
          ),
        };

        mainWindow.setBounds(adjustedBounds);
      },
      catch: (error): DisplayMetricsError => ({
        code: 'BOUNDS_ADJUSTMENT_FAILED' as const,
        message: `Failed to adjust window bounds: ${
          error instanceof Error ? error.message : String(error)
        }`,
      }),
    });
  };

  const displayMetricsChangedWrapper = () => {
    const handlerResult = Effect.runSync(
      Effect.result(displayMetricsChangedHandler()),
    );
    if (handlerResult._tag === 'Failure') {
      const error = handlerResult.failure;
      match(error.code)
        .with('WINDOW_DESTROYED', () => {
          // ウィンドウが破棄されている場合はログ出力しない（正常な状態）
        })
        .with('BOUNDS_ADJUSTMENT_FAILED', () => {
          logger.error({
            message: `Display metrics changed handler error: ${error.message}`,
          });
        })
        .exhaustive();
    }
  };

  screen.on('display-metrics-changed', displayMetricsChangedWrapper);

  // ウィンドウ破棄時にイベントリスナーを削除
  mainWindow.once('closed', () => {
    // 写真のウィンドウだけが残ると、一覧へ戻る手段が無くなる
    closeViewerWindow();
    screen.removeListener(
      'display-metrics-changed',
      displayMetricsChangedWrapper,
    );
  });

  return mainWindow;
}

/** ウィンドウの位置と大きさを、次の起動のために保存する */
const saveWindowBounds = (window: BrowserWindow): void => {
  if (!windowBoundsStore) {
    logger.error({
      message: 'windowBoundsStore not initialized when saving window bounds',
    });
    return;
  }
  if (window.isDestroyed()) {
    return;
  }
  // 最大化したウィンドウの getBounds は、Windows では画面の外へ 8px はみ出した値になる
  windowBoundsStore.save({
    ...window.getNormalBounds(),
    maximized: window.isMaximized(),
  });
};

let mainWindow: BrowserWindow | null = null;
/**
 * 既存のメインウィンドウを取得する。
 * 存在しない場合は null を返す。写真のウィンドウ（`electron/viewerWindow.ts`）は返さない。
 */
const getWindow = (): BrowserWindow | null => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  return null;
};
/**
 * window が存在しなければ新しく作成する
 * 存在していれば取得する
 */
const createOrGetWindow = (): BrowserWindow => {
  const window = getWindow();
  if (window) {
    return window;
  }
  mainWindow = createWindow();
  return mainWindow;
};

/**
 * システムトレイに常駐させるための初期化処理を行う。
 * アプリの終了が確定したとき（will-quit）に破棄され、ウィンドウ表示などのメニューを提供する。
 *
 * @param showWindow ウィンドウを出す操作。終了の手順の間は出さないよう、呼び出し側が判断を包んで渡す
 */
const setTray = (showWindow: () => void) => {
  let tray: Tray | null = null;

  const createTray = async () => {
    if (tray !== null) {
      return;
    }

    const appPath = app.isPackaged ? process.resourcesPath : app.getAppPath();
    const iconPath = join(appPath, 'assets', 'icon.png');

    // アイコンパスの存在確認。トレイはアプリ本体の動作に必須ではないため、
    // 確認に失敗しても起動は止めずトレイ作成だけを諦める（原因はログで区別する）
    const iconExists = await Effect.runPromise(
      Effect.result(pathExistsAsync(iconPath)),
    );
    if (Result.isFailure(iconExists)) {
      logger.error({
        message: `トレイアイコンにアクセスできません: ${iconPath}`,
        stack: iconExists.failure,
      });
      return;
    }
    if (!iconExists.success) {
      logger.error({ message: `トレイアイコンが見つかりません: ${iconPath}` });
      return;
    }
    logger.info({ message: `トレイアイコンが見つかりました: ${iconPath}` });

    // トレイ作成（同期処理だがエラーの可能性あり）
    const trayExit = Effect.runSyncExit(
      Effect.try({
        try: () => new Tray(iconPath),
        catch: (error) => ({
          type: 'TRAY_CREATE_FAILED' as const,
          message: JSON.stringify(error),
        }),
      }),
    );
    if (trayExit._tag === 'Failure') {
      logger.error({
        message: 'トレイの作成に失敗しました',
      });
      return;
    }
    tray = trayExit.value;
    logger.info({ message: 'トレイの作成に成功しました' });

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'ウィンドウを表示',
        click: () => {
          showWindow();
        },
      },
      { type: 'separator' },
      {
        label: 'エラーログを開く',
        click: () => {
          const logPath = app.getPath('logs');
          void shell.openPath(logPath);
        },
      },
      { type: 'separator' },
      {
        label: '終了',
        click: () => {
          app.quit();
        },
      },
    ]);

    if (tray) {
      tray.setToolTip(app.name);
      tray.setContextMenu(contextMenu);

      // トレイアイコンクリック時にウィンドウを表示
      tray.on('click', () => {
        showWindow();
      });
    }
  };

  // 終了の手順（処理本体の終了を待つ）の間もトレイから操作できるよう、破棄は終了が確定してからにする。
  // before-quit は処理本体の終了を待つために取り消されるので、その時点で破棄すると戻らない
  app.on('will-quit', () => {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  });

  return createTray();
};

/**
 * メインウィンドウをリロードする。
 * ウィンドウが存在しない場合は何もしない。
 */
export const reloadMainWindow = (): void => {
  const window = getWindow();
  if (window) {
    window.reload();
  }
};

/**
 * 開いているウィンドウの位置と大きさを保存する。
 *
 * アプリの終了では、ウィンドウが閉じる（`close`）より先に処理本体を終了させるので、
 * 終了の手順（`electron/lib/appLifecycle.ts`）の最初に呼び、処理本体が動いているうちに保存を頼む。
 */
export const saveOpenWindowBounds = (): void => {
  const window = getWindow();
  if (window) {
    saveWindowBounds(window);
  }
  saveViewerWindowState();
};

export { setTray, createOrGetWindow, getWindow };

/**
 * ウィンドウの位置と大きさの保存先を受け取る。最初のウィンドウを作る前に 1 度だけ呼ぶ。
 */
export const initializeWindowBoundsStore = (store: WindowBoundsStore): void => {
  windowBoundsStore = store;
};
