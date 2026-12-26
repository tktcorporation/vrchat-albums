/**
 * main プロセスの入口。ウィンドウ・トレイ・自動更新・OS の操作・エラー監視の初期化を受け持つ。
 *
 * tRPC の router・サービス・DB・worker は処理本体（utilityProcess、入口は `electron/backend/main.ts`）で動かし、
 * main は読み込まない。main と処理本体の分担とつなぎ方は `electron/lib/trpcTransport/index.ts` の JSDoc にある。
 */
import * as os from 'node:os';
import * as path from 'node:path';

import { captureException, captureMessage } from '@sentry/electron/main';
import { Effect } from 'effect';
import { app, BrowserWindow, dialog } from 'electron';
import { autoUpdater } from 'electron-updater';
import * as originalFs from 'original-fs';

import { registerWindowControls, revealWindow } from './appWindow';
import * as electronUtil from './electronUtil';
import { createAppLifecycle } from './lib/appLifecycle';
import { createBackendSupervisor } from './lib/backendProcess/supervisor';
import {
  createElectronHostInfo,
  createElectronHostShell,
} from './lib/host/electronHost';
import { createElectronUpdater } from './lib/host/electronUpdater';
import { createStagedUpdate } from './lib/host/stagedUpdate';
import { configureErrorReporting, logger } from './lib/logger';
import {
  initializeMainSentry,
  isMainSentryInitialized,
} from './lib/sentryMain';
import {
  readSettingsSnapshot,
  resolveSettingStoreName,
  settingStoreFilePath,
} from './lib/settingsFile';
import { startTrpcBroker } from './lib/trpcTransport';
import { holdDragFiles, registerPhotoDrag } from './photoDrag';
import { announcePhotoRemoved, registerViewerWindow } from './viewerWindow';
import { registerThemeSource, roundWindowCorners } from './windowSurface';

const hostInfo = createElectronHostInfo(app);

const settingsFilePath = settingStoreFilePath(
  hostInfo.paths.userData,
  resolveSettingStoreName(),
);
/** 設定ファイルを書くのは処理本体なので、main は使うたびに読み直す */
const readSettings = () => readSettingsSnapshot(settingsFilePath);

configureErrorReporting({
  source: 'electron-main',
  isTermsAccepted: () => readSettings().termsAccepted,
  captureException,
  captureMessage,
});

// 処理本体のイベントの送り道は、SDK の初期化が utilityProcess.fork を包むことで作られる。
// 処理本体の起動より先に初期化する
initializeMainSentry(readSettings);

/** インストールした Windows のアプリでだけ、更新を裏で用意して切り替える */
const stagedUpdate =
  process.platform === 'win32' && app.isPackaged
    ? createStagedUpdate({
        installDir: path.dirname(app.getPath('exe')),
        currentVersion: app.getVersion(),
        fs: originalFs,
      })
    : null;

const backend = createBackendSupervisor({
  hostInfo,
  errorReporting: isMainSentryInitialized(),
  shell: createElectronHostShell({
    reloadWindow: electronUtil.reloadMainWindow,
    onTermsAccepted: () => initializeMainSentry(readSettings),
    photoRemoved: announcePhotoRemoved,
    holdDragFiles,
  }),
  // 更新のインストールでも、通常の終了と同じ手順で処理本体を終えてからインストーラに渡す
  updater: createElectronUpdater(
    autoUpdater,
    {
      prepareQuit: () => lifecycle.shutdown('installUpdate'),
      forceQuit: () => lifecycle.forceQuit(),
    },
    stagedUpdate,
    (status) => backend.send({ kind: 'updateStatus', status }),
  ),
  // lifecycle は下で作る。この関数は処理本体の起動（app の準備の後）にだけ呼ばれる
  isBackgroundSyncEnabled: () => lifecycle.isInBackground(),
  // 処理本体の中の接続と購読は失われたので、画面を読み込み直して接続を張り直す
  onRestarted: () => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.reload();
    }
  },
  onGiveUp: () => {
    dialog.showErrorBox(
      'VRChat Albums',
      'アプリの処理を続けられなくなったため終了します。もう一度起動してください。',
    );
    app.quit();
  },
});

const lifecycle = createAppLifecycle({
  app,
  backend,
  getWindows: () => BrowserWindow.getAllWindows(),
  getMainWindow: electronUtil.getWindow,
  saveWindowBounds: electronUtil.saveOpenWindowBounds,
  isBackgroundEnabled: () => readSettings().backgroundFileCreateFlag,
  platform: process.platform,
});

/** 起動の始めに、用意した更新への切り替えを試している間か */
let isSwitchingOnStartup = false;

/**
 * 利用者の操作（トレイ・Dock・二重起動）でウィンドウを出す。終了の手順の間は出さない。
 * 起動の始めの切り替えの間も出さない。処理本体を起動する前なので、出しても画面とつながらない
 */
const showWindow = (): void => {
  if (isSwitchingOnStartup) {
    return;
  }
  lifecycle.whenRunning(() => {
    revealWindow(electronUtil.createOrGetWindow());
  });
};

// preload は文書が読み込まれるたびに port を頼む。最初のウィンドウより先に受け付けを始めるため、
// モジュールの読み込み時に呼ぶ。アプリの終了まで止めないので、戻り値の停止関数は使わない
startTrpcBroker({ backend });

electronUtil.initializeWindowBoundsStore({
  load: () => readSettings().windowBounds,
  save: (bounds) => backend.send({ kind: 'setWindowBounds', bounds }),
});

roundWindowCorners();
registerWindowControls();
registerThemeSource();
registerPhotoDrag();
registerViewerWindow({
  loadState: () => readSettings().viewerWindow,
  saveState: (state) => backend.send({ kind: 'setViewerWindow', state }),
  getMainWindow: electronUtil.getWindow,
  whenRunning: lifecycle.whenRunning,
});

/**
 * アプリケーション全体の初期化を行うメイン関数。
 * 処理本体の起動とウィンドウの生成を行う。ウィンドウは処理本体の準備を待たずに作り、
 * 画面からの要求は処理本体の準備が済むまで処理本体の側で待たせる。
 */
const initializeApp = async () => {
  // Skip single instance lock in Playwright tests
  if (!process.env.PLAYWRIGHT_TEST) {
    const gotTheLock = app.requestSingleInstanceLock();
    if (!gotTheLock) {
      app.quit();
      return;
    }
  }

  if (stagedUpdate) {
    // ショートカットから開くと、現在のフォルダはインストール先になる。アプリから開いた画像ビューアなどが
    // 引き継ぐと、アプリを閉じた後も使われたままになり、フォルダの名前を替えられない
    Effect.runSync(
      Effect.try(() => process.chdir(os.homedir())).pipe(Effect.ignore),
    );
    isSwitchingOnStartup = true;
    if (await stagedUpdate.switchOnStartup()) {
      app.quit();
      return;
    }
    isSwitchingOnStartup = false;
    // 二重起動ですぐ終わるアプリは切り替えないよう、確かめた後で登録する。
    // PC の終了と一緒に終わるときは quit が届かないので、次に開いたときに切り替える
    app.on('quit', stagedUpdate.switchOnQuit);
  }

  backend.start();

  electronUtil.createOrGetWindow();

  void electronUtil.setTray(showWindow);

  // electron-unhandled は top-level await を含む ESM のため、CJS の main バンドルから
  // require() で読めない。外部モジュールのまま動的 import で読み込む。
  const { default: unhandled } = await import('electron-unhandled');
  unhandled({
    logger: (error) => logger.error({ message: error }),
  });
};

app
  .whenReady()
  .then(initializeApp)
  .catch((error) => logger.error({ message: error }));

process.on('uncaughtException', (error) => logger.error({ message: error }));
process.on('unhandledRejection', (error) => logger.error({ message: error }));

app.on('second-instance', showWindow);

// macOS では起動直後（ウィンドウの描画前）にも activate が届く。描画前のウィンドウは
// revealWindow が見せないので、最初の表示は createAppWindow の ready-to-show に任せられる。
// 見えているウィンドウがあれば OS がそれを前面に出すので、一覧を写真のウィンドウに重ねない
app.on('activate', (_event, hasVisibleWindows) => {
  if (!hasVisibleWindows) {
    showWindow();
  }
});
