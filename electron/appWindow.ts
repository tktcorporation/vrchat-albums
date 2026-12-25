import { join } from 'node:path';

import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  ipcMain,
  shell,
} from 'electron';
import { match } from 'ts-pattern';

import {
  type AppEntry,
  checkExternalUrl,
  decideNavigation,
} from './lib/externalUrl';
import { logger } from './lib/logger';
import {
  followTheme,
  frameArguments,
  surfaceOptions,
  type WindowSurface,
} from './windowSurface';

/**
 * アプリの画面を読み込むウィンドウの共通部分。
 * 一覧（`electron/electronUtil.ts`）と写真（`electron/viewerWindow.ts`）のどちらも、ここから作る。
 */

// electron-is-dev 3.0 は Pure ESM のため CommonJS ビルドと互換性がない
// Electron ネイティブの app.isPackaged を使用
const isDev = !app.isPackaged;

/** ready-to-show が届かないときに、ウィンドウを強制的に表示するまでの待ち時間 */
const WINDOW_SHOW_FALLBACK_MS = 5000;

/**
 * 最初の表示（ready-to-show、または待ち時間切れによる表示）を済ませたウィンドウ。
 * まだ入っていないウィンドウは描画前なので、前面に出す要求（`revealWindow`）では見せず、
 * createAppWindow の最初の表示に任せる。
 */
const initiallyShownWindows = new WeakSet<BrowserWindow>();

/**
 * 許可済みの URL を既定のブラウザで開く。開けなかった場合（スキームに対応するアプリが無い等）は
 * ナビゲーションのイベントハンドラ内で拾える呼び出し元が無いため、ログに残す。
 */
const openAllowedExternalUrl = (url: string): void => {
  shell.openExternal(url).catch((error: unknown) => {
    logger.warn({
      message: `Failed to open external URL: ${url}`,
      stack: error instanceof Error ? error : new Error(String(error)),
    });
  });
};

/**
 * ウィンドウの webContents に、アプリ外への遷移・ウィンドウ生成・権限要求を
 * 塞ぐガードを登録する。
 *
 * レンダラーに外部由来の文字列（VRChat のログから読んだワールド名やプレイヤー名など）が入り込んでも、
 * ウィンドウがアプリ外のページを読み込んだり、OS のスキームハンドラを起動したりしない
 * ようにする。許可するのは、アプリ本体への遷移と、checkExternalUrl が許可した URL を
 * 既定のブラウザで開くことだけ。
 */
const hardenWebContents = (
  browserWindow: BrowserWindow,
  appEntry: AppEntry,
): void => {
  const { webContents } = browserWindow;

  // ウィンドウのページ遷移。リンクのクリックやファイルのドロップによる遷移（will-navigate）に加え、
  // 許可した遷移や loadURL の読み込み先がサーバー側でリダイレクトされた場合（will-redirect）も
  // 同じ判定にかける。アプリ外の https は既定のブラウザへ回す
  const guardNavigation = (event: {
    url: string;
    preventDefault: () => void;
  }) => {
    match(decideNavigation(event.url, appEntry))
      .with({ action: 'allow' }, () => {
        // アプリ本体への遷移は preventDefault せずそのまま通す
      })
      .with({ action: 'openExternal' }, (decision) => {
        event.preventDefault();
        openAllowedExternalUrl(decision.url);
      })
      .with({ action: 'block' }, (decision) => {
        event.preventDefault();
        logger.warn({
          message: `Blocked navigation outside the app: ${decision.reason.type} ${decision.reason.input}`,
        });
      })
      .exhaustive();
  };
  webContents.on('will-navigate', guardNavigation);
  webContents.on('will-redirect', (event) => {
    // will-redirect はサブフレームでも発火する。アプリは iframe を持たないため、
    // サブフレームのリダイレクトは外部ブラウザへも回さずに止める
    if (!event.isMainFrame) {
      event.preventDefault();
      logger.warn({
        message: `Blocked subframe redirect: ${event.url}`,
      });
      return;
    }
    guardNavigation(event);
  });

  // target="_blank" や window.open。アプリ内に新しいウィンドウは作らない
  webContents.setWindowOpenHandler(({ url }) => {
    const checked = checkExternalUrl(url);
    if (checked.ok) {
      openAllowedExternalUrl(checked.url);
    } else {
      logger.warn({
        message: `Blocked window.open: ${checked.rejection.type} ${checked.rejection.input}`,
      });
    }
    return { action: 'deny' };
  });

  // アプリは <webview> を使わないため、注入されたタグからのゲストページ生成を拒否する
  webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
    logger.warn({ message: 'Blocked <webview> attachment' });
  });

  // レンダラーはカメラ・通知・クリップボード読み取り等の権限を要する Web API を
  // 使わない（クリップボード操作と通知は処理本体の依頼で main が行う）ため、すべて拒否する
  webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      logger.warn({ message: `Denied permission request: ${permission}` });
      callback(false);
    },
  );
  webContents.session.setPermissionCheckHandler(() => false);
};

/**
 * アプリの画面を読み込むウィンドウを作る。描画が済むまで表示しない。
 *
 * @param surface 面の色と縁の色の決め方
 * @param hash 読み込む画面の種類。`src/main.tsx` が見て、一覧と写真を出し分ける
 */
export const createAppWindow = (
  options: BrowserWindowConstructorOptions,
  surface: WindowSurface,
  hash?: string,
): BrowserWindow => {
  const window = new BrowserWindow({
    frame: false,
    titleBarStyle: 'hidden',
    // macOS の信号ボタンを、高さ 52px の操作バーの縦の中央に置く。ボタンの高さは 14px
    trafficLightPosition: { x: 19, y: 19 },
    // 信号ボタンの右端を、画面の CSS に env(titlebar-area-x) で渡す。全画面では 0 になる。
    // ほかの OS では、ウィンドウの中に OS のボタンが重なって出るので付けない
    ...(process.platform === 'darwin' && { titleBarOverlay: true }),
    fullscreenable: true,
    ...options,
    ...surfaceOptions(surface),
    show: false,
    // いずれも Electron の既定値と同じだが、既定値の変更や設定の書き換えで
    // 気づかないうちに緩まないよう明示する。preload は sandbox 内で動くよう
    // electron/vite.config.preload.ts で 'electron' 以外を 1 ファイルにバンドルしている。
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      additionalArguments: frameArguments(surface),
    },
  });

  followTheme(window, surface);

  const sendFullScreen = (): void => {
    window.webContents.send('window:fullscreen', window.isFullScreen());
  };
  window.on('enter-full-screen', sendFullScreen);
  window.on('leave-full-screen', sendFullScreen);
  window.webContents.on('dom-ready', sendFullScreen);

  const devServerUrl = `http://localhost:${process.env.PORT ?? 3000}`;
  const indexHtmlPath = join(__dirname, '../src/out/index.html');
  const appEntry: AppEntry = isDev
    ? { kind: 'devServer', origin: new URL(devServerUrl).origin }
    : {
        kind: 'file',
        filePath: indexHtmlPath,
        windows: process.platform === 'win32',
      };

  // 描画が終わらないまま（レンダラーのクラッシュ等）ウィンドウが見えなくならないよう、
  // ready-to-show が来なくても一定時間で表示する。
  // どちらの経路も、もう一方が表示した後や、表示後にユーザーが最小化・非表示にした後には
  // show() を呼ばない（呼ぶとウィンドウが元に戻されて前面に出てしまう）。
  const showInitially = (): void => {
    if (window.isDestroyed() || initiallyShownWindows.has(window)) {
      return;
    }
    initiallyShownWindows.add(window);
    window.show();
  };
  const showFallbackTimer = setTimeout(showInitially, WINDOW_SHOW_FALLBACK_MS);
  window.once('ready-to-show', () => {
    clearTimeout(showFallbackTimer);
    showInitially();
  });

  // ガードは読み込み開始より前に登録し、最初のページからナビゲーションを制限する
  hardenWebContents(window, appEntry);

  if (isDev) {
    void window.loadURL(hash ? `${devServerUrl}/#${hash}` : devServerUrl);
  } else {
    void window.loadFile(indexHtmlPath, hash ? { hash } : undefined);
  }
  return window;
};

/**
 * ユーザー操作（トレイ・Dock・二重起動・一覧で押した写真）に応えてウィンドウを前面に出す。
 * 最初の表示を済ませていないウィンドウは描画前で中身が無いため、何もしない
 * （描画が済めば createAppWindow の ready-to-show で表示される）。
 */
export const revealWindow = (window: BrowserWindow): void => {
  if (window.isDestroyed() || !initiallyShownWindows.has(window)) {
    return;
  }
  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
};

/**
 * 画面の上端にある最小化・最大化・閉じるボタンの操作を受け付ける。
 * どのウィンドウでも、ボタンを押した画面のウィンドウだけを動かす。起動時に 1 度だけ呼ぶ。
 */
export const registerWindowControls = (): void => {
  const on = (channel: string, act: (window: BrowserWindow) => void) => {
    ipcMain.on(channel, (event) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (window) {
        act(window);
      }
    });
  };
  on('minimize', (window) => {
    window.minimize();
  });
  on('maximize', (window) => {
    if (window.isMaximized()) {
      window.unmaximize();
    } else {
      window.maximize();
    }
  });
  on('close', (window) => {
    window.close();
  });
};
