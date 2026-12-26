/**
 * main プロセスで、アプリ全体の状態のうち「常駐中か」と「終了の手順」を 1 か所で持つ。
 *
 * 常駐中か（ウィンドウをすべて閉じてトレイに残っているか）は、処理本体（utilityProcess）の
 * 定期的なログの同期を動かすかを決める。処理本体は落ちて起動し直すことがあるので、
 * 状態はここに持ち、処理本体には変わったときと起動のたびに伝える（`./backendProcess/supervisor.ts` の
 * `isBackgroundSyncEnabled`）。止まっている間に常駐へ入っても、次の起動で伝わる。
 *
 * 終了の手順は、通常の終了（`before-quit`）と更新のインストール（`quitAndInstall`）で同じものを使う。
 * 1. ウィンドウの位置と大きさの保存を処理本体へ頼む（処理本体が設定ファイルを書く）
 * 2. ウィンドウを隠す。画面との接続はこの後で閉じるので、操作できるように見せない。
 *    更新のインストールでは一覧のウィンドウだけを残す。画面は更新中の表示に替わっている
 *    （`src/v2/components/UpdateInstallingScreen.tsx`）
 * 3. 処理本体に終了を頼み、DB を閉じて終わるのを待つ
 * 手順は 1 度だけ走り、終わった後の `before-quit` では処理本体を待ち直さない。
 * Windows で、用意した版への切り替え（`./host/stagedUpdate.ts`）でなく通常のインストーラで更新するときだけは、
 * 手順が終わってインストーラが起動した後も、その窓が出るまで終了を待って一覧のウィンドウを残す（`INSTALLER_WINDOW_LEAD_MS`）。何も出ていない間があると、アプリが落ちたように見えるため。
 * 手順が始まった後はウィンドウを出さない（`whenRunning`）。出しても画面との接続は閉じていて操作できない。
 *
 * Electron の `app` とウィンドウは引数で受け取る。テストが偽物を渡して手順を確かめるため。
 */
import { match, P } from 'ts-pattern';

import type { BackendSupervisor } from './backendProcess/supervisor';

/** このモジュールが使う Electron の `app` の部分 */
export interface LifecycleApp {
  on(event: 'window-all-closed', listener: () => void): unknown;
  on(event: 'browser-window-created', listener: () => void): unknown;
  on(event: 'will-quit', listener: () => void): unknown;
  on(
    event: 'before-quit',
    listener: (event: { preventDefault(): void }) => void,
  ): unknown;
  quit(): void;
}

/** 終了の手順で隠すウィンドウ */
export interface LifecycleWindow {
  isDestroyed(): boolean;
  hide(): void;
}

/**
 * インストーラを起動してからアプリを終えるまでに、更新中の画面を残す時間。
 *
 * インストーラ（NSIS）は、起動から窓を出すまでに 1 秒ほどかかる。窓を出した後、動いているアプリを
 * 探して強制終了するまでにはさらに 1 秒以上あるので、それより前に終わる長さにする。
 */
export const INSTALLER_WINDOW_LEAD_MS = 1_200;

/** 終了の手順を走らせる理由 */
export type ShutdownReason = 'quit' | 'installUpdate';

export interface AppLifecycleDeps {
  readonly app: LifecycleApp;
  readonly backend: Pick<BackendSupervisor, 'send' | 'stop'>;
  readonly getWindows: () => readonly LifecycleWindow[];
  /** 更新のインストールの間、更新中の画面を出し続けるウィンドウ。無ければ null */
  readonly getMainWindow: () => LifecycleWindow | null;
  /** 開いているウィンドウ（一覧と写真）の位置と大きさの保存を処理本体へ頼む */
  readonly saveWindowBounds: () => void;
  /** 設定の「ウィンドウを閉じても常駐する」。ウィンドウをすべて閉じたときに読む */
  readonly isBackgroundEnabled: () => boolean;
  readonly platform: NodeJS.Platform;
  /** 待ってから関数を呼ぶ。テストが時間を進めずに確かめるための差し替え口。既定は setTimeout */
  readonly schedule?: (callback: () => void, delayMs: number) => void;
}

export interface AppLifecycle {
  /** アプリが常駐中か。処理本体の起動のたびに読まれる */
  readonly isInBackground: () => boolean;
  /**
   * 終了の手順を走らせ、処理本体が終わるまで待つ。何度呼んでも手順は 1 度だけ走る。
   * アプリは終えない（終えるのは呼び出し側。`before-quit` か electron-updater）
   */
  readonly shutdown: (reason: ShutdownReason) => Promise<void>;
  /** 終了の手順が始まっているか */
  readonly isShuttingDown: () => boolean;
  /**
   * 終了の手順が始まっていなければ `fn` を実行する。ウィンドウを出す入口（トレイ・二重起動・Dock・一覧で押した写真）が使う
   */
  readonly whenRunning: (fn: () => void) => void;
  /**
   * アプリを終える。終了が確定した（`will-quit` が届いた）後なら何もしない。
   * 更新のインストーラを起動できず、アプリが終わらないまま残るのを防ぐために使う
   */
  readonly forceQuit: () => void;
}

type ShutdownPhase =
  | { readonly phase: 'running' }
  | { readonly phase: 'stopping'; readonly done: Promise<void> }
  // 処理本体が終わった。leadMs は、次の before-quit から実際に終えるまでウィンドウを残す時間
  | { readonly phase: 'stopped'; readonly leadMs: number }
  // インストーラの窓が出るのを待っている。この間の before-quit はすべて取り消す
  | { readonly phase: 'waitingForInstaller' };

/**
 * アプリの状態を持ち、`app` のイベントを購読する。main プロセスで 1 度だけ作る。
 */
export const createAppLifecycle = (deps: AppLifecycleDeps): AppLifecycle => {
  let inBackground = false;
  let shutdownPhase: ShutdownPhase = { phase: 'running' };
  let willQuit = false;
  const schedule =
    deps.schedule ??
    ((callback: () => void, delayMs: number) => {
      setTimeout(callback, delayMs);
    });

  const setBackground = (enabled: boolean): void => {
    if (inBackground === enabled) {
      return;
    }
    inBackground = enabled;
    deps.backend.send({ kind: 'setBackgroundSync', enabled });
  };

  const shutdown = (reason: ShutdownReason): Promise<void> =>
    match(shutdownPhase)
      .with({ phase: P.union('stopped', 'waitingForInstaller') }, () =>
        Promise.resolve(),
      )
      .with({ phase: 'stopping' }, ({ done }) => done)
      .with({ phase: 'running' }, () => {
        deps.saveWindowBounds();
        const kept = reason === 'installUpdate' ? deps.getMainWindow() : null;
        for (const window of deps.getWindows()) {
          if (window !== kept && !window.isDestroyed()) {
            window.hide();
          }
        }
        // AppImage は新しい版をすぐ起動するので、残っていると二重起動とみなされて新しい版が終わる
        const leadMs =
          reason === 'installUpdate' && deps.platform === 'win32'
            ? INSTALLER_WINDOW_LEAD_MS
            : 0;
        const done = deps.backend.stop().then(() => {
          shutdownPhase = { phase: 'stopped', leadMs };
        });
        shutdownPhase = { phase: 'stopping', done };
        return done;
      })
      .exhaustive();

  /** 処理本体が終わった後に、もう何も待たずにアプリを終える */
  const quitNow = (): void => {
    shutdownPhase = { phase: 'stopped', leadMs: 0 };
    deps.app.quit();
  };

  deps.app.on('window-all-closed', () => {
    // macOS はウィンドウを閉じてもアプリを動かし続ける慣習なので、常駐とは扱わない
    if (deps.platform === 'darwin') {
      return;
    }
    if (deps.isBackgroundEnabled()) {
      setBackground(true);
      return;
    }
    deps.app.quit();
  });

  // 常駐中にウィンドウを開くのは、トレイ・二重起動・Dock からウィンドウを作り直すときだけ
  deps.app.on('browser-window-created', () => {
    setBackground(false);
  });

  // 処理本体に DB を閉じさせてから終える。終了の途中で DB への書き込みが切れないようにするため
  deps.app.on('before-quit', (event) => {
    match(shutdownPhase)
      .with({ phase: 'stopped', leadMs: 0 }, () => {
        // 取り消さずに終える
      })
      .with({ phase: 'stopped' }, ({ leadMs }) => {
        event.preventDefault();
        shutdownPhase = { phase: 'waitingForInstaller' };
        schedule(quitNow, leadMs);
      })
      .with({ phase: 'waitingForInstaller' }, () => {
        event.preventDefault();
      })
      .with({ phase: P.union('running', 'stopping') }, () => {
        event.preventDefault();
        void shutdown('quit').then(() => {
          deps.app.quit();
        });
      })
      .exhaustive();
  });

  deps.app.on('will-quit', () => {
    willQuit = true;
  });

  return {
    isInBackground: () => inBackground,
    shutdown,
    isShuttingDown: () => shutdownPhase.phase !== 'running',
    whenRunning: (fn) => {
      if (shutdownPhase.phase === 'running') {
        fn();
      }
    },
    forceQuit: () => {
      if (!willQuit) {
        quitNow();
      }
    },
  };
};
