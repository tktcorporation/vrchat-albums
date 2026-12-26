/**
 * Windows の更新を、アプリが動いている間に用意し、閉じている間に切り替える。
 *
 * インストーラに新しい版をインストール先の隣（`<インストール先>.next`）へ展開させておき、アプリが終わったら
 * フォルダの名前を替えて入れ替える。インストーラの側の処理は `installer/windows.nsh` の customInit にある。
 *
 * 切り替えの機会は 3 つある。
 * - アプリを閉じたとき。閉じるだけで、次に開くと新しい版になる
 * - 「再起動して更新」を押したとき。切り替えた後にアプリを開く
 * - アプリを開いたとき。PC の終了と一緒に終わったなど、閉じたときに切り替えられなかった用意が残っていれば、
 *   ウィンドウを出す前に切り替えて開き直す
 *
 * 切り替えは、アプリが開いていれば何もせずに終わる。利用者が開いたアプリを終わらせることは無い。
 * 開き直すためにアプリを終えるのは、インストーラが待ち始めたのを確かめてからにする。インストーラは、別の
 * インストーラが動いているときや壊れているときは何もせずに終わり、アプリだけが消えたままになるため。
 */
import { type ChildProcess, spawn } from 'node:child_process';
import type * as NodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { Effect } from 'effect';
import { z } from 'zod';

import { logger } from '../logger';

/** 用意が最後まで済んだ印。展開したファイルをディスクに書き切った後に、`.next` の中へ書く */
const READY_FILE = 'update-ready.json';

/**
 * インストーラが、アプリの終わりを待ち始めたときに `.next` の中へ書く印。
 * 前に閉じたアプリの始めたインストーラが書いたものと取り違えないよう、待っているアプリの PID を付ける
 */
const SWITCHING_FILE = `switching-${process.pid}`;

const ReadySchema = z.object({
  version: z.string(),
  installerPath: z.string(),
  /** 最後に切り替えを始めた時刻（Date.now）。まだなら 0 */
  switchStartedAt: z.number(),
  /** 切り替えて開き直そうとした回数 */
  relaunchAttempts: z.number(),
  /** 入れ替わらないので諦めた。この版は通常のインストーラで入れる */
  abandoned: z.boolean(),
});

type Ready = z.infer<typeof ReadySchema>;

/**
 * 始めた切り替えが、まだ動いているかもしれない時間。
 *
 * 閉じたときの切り替えの途中で開き直されたアプリが、起動のときの切り替えを始めると、先の切り替えと重なって
 * 後の方は何もせずに終わる。インストーラの待ち時間（アプリの終了 15 秒、名前の変更 5 秒）より長くとる。
 */
export const SWITCH_IN_PROGRESS_MS = 60_000;

/** 切り替えて開き直すのをこの回数試しても入れ替わらなければ、諦めて通常のインストーラに任せる */
export const MAX_RELAUNCH_ATTEMPTS = 2;

/** インストーラが待ち始めるのを待つ上限。初めて動かす実行ファイルは、ウイルス対策の検査で起動が遅れる */
const SWITCH_ACK_TIMEOUT_MS = 10_000;

/** 用意に使う上限。別のインストーラが終わるのを待つ時間と、展開の時間のそれぞれに使う。普通は数秒で済む */
const STAGE_TIMEOUT_MS = 5 * 60_000;

/** 展開に失敗したときのインストーラの終了コード（`installer/windows.nsh`） */
const STAGE_FAILED_EXIT_CODE = 3;

/**
 * 別のインストーラが動いていて始められなかったときに、試し直す間隔。
 * 前に閉じたアプリの始めた用意や切り替えが、開き直した後もしばらく動いていることがある。
 */
const BUSY_RETRY_INTERVAL_MS = 2_000;

/** 「再起動して更新」で試し直す回数。待たせている利用者がいるので、用意よりも早く諦める */
const RELAUNCH_BUSY_RETRIES = 5;

export interface StagedUpdate {
  /** 新しい版を用意する。用意できたら true。できなければ、更新は通常のインストーラで行う */
  readonly stage: (installerPath: string, version: string) => Promise<boolean>;
  /** 用意があれば、アプリが終わるのを待って入れ替える処理を始める。アプリを終えるときに呼ぶ */
  readonly switchOnQuit: () => void;
  /**
   * 用意があれば、アプリが終わるのを待って入れ替え、開き直す処理を始める。
   * true なら始まっているので、呼び出し側はアプリを終える
   */
  readonly switchAndRelaunch: () => Promise<boolean>;
  /**
   * 前回の終了で切り替わらなかった用意があれば、切り替えて開き直す処理を始める。
   * 二重起動でないことを確かめた後、ウィンドウを出す前に呼ぶ。true ならアプリを終える
   */
  readonly switchOnStartup: () => Promise<boolean>;
}

export interface StagedUpdateDeps {
  /** アプリの実行ファイルがあるフォルダ */
  readonly installDir: string;
  readonly currentVersion: string;
  /**
   * asar を普通のファイルとして扱う fs。Electron が差し替えた fs では、`.next` の中の app.asar がフォルダに見える
   */
  readonly fs: typeof NodeFs;
  readonly spawnInstaller?: (
    installerPath: string,
    args: readonly string[],
  ) => ChildProcess;
}

/**
 * インストーラを起動する。アプリが終わった後も動き続ける。
 *
 * 現在のフォルダはインストール先の外にする。中にあると、フォルダの名前を替えられない。
 */
const spawnDetached = (
  installerPath: string,
  args: readonly string[],
): ChildProcess => {
  const child = spawn(installerPath, [...args], {
    cwd: os.tmpdir(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  return child;
};

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const toError = (cause: unknown): Error =>
  cause instanceof Error ? cause : new Error(String(cause));

/** 終了コード。シグナルで終わったら null。起動できなければ失敗する */
const waitForExit = (child: ChildProcess): Promise<number | null> =>
  new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });

export const createStagedUpdate = ({
  installDir,
  currentVersion,
  fs,
  spawnInstaller = spawnDetached,
}: StagedUpdateDeps): StagedUpdate => {
  const nextDir = `${installDir}.next`;
  const readyPath = path.join(nextDir, READY_FILE);
  const switchingPath = path.join(nextDir, SWITCHING_FILE);
  /** 進行中の用意。同じ版の用意を重ねて始めない */
  let staging: {
    readonly version: string;
    readonly done: Promise<boolean>;
  } | null = null;
  /** 「再起動して更新」で始めたか。通常のインストーラに任せたときも、アプリを終えるときに重ねて始めない */
  let relaunchRequested = false;

  const readReady = (): Ready | null =>
    Effect.runSync(
      Effect.try(() =>
        ReadySchema.parse(JSON.parse(fs.readFileSync(readyPath, 'utf8'))),
      ).pipe(
        // 用意が無いのが普通の状態。壊れた印も、用意が無いのと同じに扱う
        Effect.orElseSucceed(() => null),
      ),
    );

  const writeReady = (ready: Ready): void => {
    fs.writeFileSync(readyPath, JSON.stringify(ready), { flush: true });
  };

  /** 今の版と違う用意。インストーラは electron-updater が消すことがある */
  const findStaged = (): Ready | null => {
    const ready = readReady();
    return ready !== null &&
      ready.version !== currentVersion &&
      fs.existsSync(ready.installerPath)
      ? ready
      : null;
  };

  const findPending = (): Ready | null => {
    const ready = findStaged();
    return ready?.abandoned ? null : ready;
  };

  /** 展開したファイルをディスクに書き切る。電源が落ちて中身の欠けたファイルに、済みの印だけが残らないようにする */
  const flush = async (): Promise<void> => {
    const entries = await fs.promises.readdir(nextDir, {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (entry.isFile()) {
        const file = await fs.promises.open(
          path.join(entry.parentPath, entry.name),
          'r+',
        );
        await file.sync().finally(() => file.close());
      }
    }
  };

  const extract = async (installerPath: string): Promise<void> => {
    const busyDeadline = Date.now() + STAGE_TIMEOUT_MS;
    for (;;) {
      const child = spawnInstaller(installerPath, ['/S', '--stage-update']);
      const { pid } = child;
      if (pid !== undefined) {
        // 利用者はアプリを使っている最中なので、展開で重くしない
        Effect.runSync(
          Effect.try(() =>
            os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL),
          ).pipe(Effect.ignore),
        );
      }
      const timer = setTimeout(() => child.kill(), STAGE_TIMEOUT_MS);
      const code = await waitForExit(child).finally(() => clearTimeout(timer));
      if (code === 0) {
        return;
      }
      if (
        code === null ||
        code === STAGE_FAILED_EXIT_CODE ||
        Date.now() >= busyDeadline
      ) {
        throw new Error(`The installer exited with ${code}`);
      }
      await wait(BUSY_RETRY_INTERVAL_MS);
    }
  };

  const runStage = async (
    installerPath: string,
    version: string,
  ): Promise<void> => {
    // 展開し直している途中のファイルを、前の用意の印で切り替えないよう、先に消す
    fs.rmSync(readyPath, { force: true });
    await extract(installerPath);
    await flush();
    writeReady({
      version,
      installerPath,
      switchStartedAt: 0,
      relaunchAttempts: 0,
      abandoned: false,
    });
  };

  const stage: StagedUpdate['stage'] = (installerPath, version) => {
    if (staging?.version === version) {
      return staging.done;
    }
    const ready = findStaged();
    if (staging === null && ready?.version === version) {
      return Promise.resolve(!ready.abandoned);
    }
    // 展開の途中で止めると、作業用のファイルが利用者のディスクに残る。別の版の用意が進んでいれば、終わるのを待つ
    const previous = staging?.done;
    const done = Effect.runPromise(
      Effect.tryPromise({
        try: async () => {
          await previous;
          await runStage(installerPath, version);
        },
        catch: toError,
      }).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          Effect.sync(() => {
            logger.warn(`更新を裏で用意できませんでした: ${error.message}`);
            return false;
          }),
        ),
      ),
    ).finally(() => {
      if (staging?.done === done) {
        staging = null;
      }
    });
    staging = { version, done };
    return done;
  };

  const spawnSwitch = (ready: Ready, relaunch: boolean): ChildProcess => {
    const child = spawnInstaller(ready.installerPath, [
      '/S',
      '--switch-update',
      `--wait-pid=${process.pid}`,
      ...(relaunch ? ['--relaunch'] : []),
    ]);
    // 起動できないときは後から error が届く。受け取らないと未処理の例外になる
    child.on('error', () => {});
    return child;
  };

  /** インストーラが待ち始めたら true。待たずに終わったら false */
  const waitForAck = async (child: ChildProcess): Promise<boolean> => {
    let exited = child.pid === undefined;
    child.once('exit', () => {
      exited = true;
    });
    const deadline = Date.now() + SWITCH_ACK_TIMEOUT_MS;
    while (!exited && Date.now() < deadline) {
      if (fs.existsSync(switchingPath)) {
        return true;
      }
      await wait(20);
    }
    child.kill();
    return false;
  };

  const relaunchWith = async (
    ready: Ready,
    busyRetries: number,
  ): Promise<boolean> => {
    if (ready.relaunchAttempts >= MAX_RELAUNCH_ATTEMPTS) {
      writeReady({ ...ready, abandoned: true });
      logger.error({
        message: new Error('The staged update could not be switched in'),
      });
      return false;
    }
    // 始めたことを先に残す。残せなければ失敗するので、起動のたびに切り替えを繰り返すことは無い
    writeReady({
      ...ready,
      switchStartedAt: Date.now(),
      relaunchAttempts: ready.relaunchAttempts + 1,
    });
    for (let retry = 0; ; retry += 1) {
      fs.rmSync(switchingPath, { force: true });
      if (await waitForAck(spawnSwitch(ready, true))) {
        return true;
      }
      if (retry === busyRetries) {
        return false;
      }
      await wait(BUSY_RETRY_INTERVAL_MS);
    }
  };

  const reportFailure = (error: Error): false => {
    logger.warn(`更新の切り替えを始められませんでした: ${error.message}`);
    return false;
  };

  const tryRelaunch = (ready: Ready, busyRetries: number): Promise<boolean> =>
    Effect.runPromise(
      Effect.tryPromise({
        try: () => relaunchWith(ready, busyRetries),
        catch: toError,
      }).pipe(Effect.catch((error) => Effect.sync(() => reportFailure(error)))),
    );

  return {
    stage,
    switchOnQuit: () => {
      const ready = relaunchRequested ? null : findPending();
      if (ready === null) {
        return;
      }
      Effect.runSync(
        Effect.try({
          try: () => {
            writeReady({ ...ready, switchStartedAt: Date.now() });
            spawnSwitch(ready, false);
          },
          catch: toError,
        }).pipe(
          Effect.catch((error) => Effect.sync(() => reportFailure(error))),
        ),
      );
    },
    switchAndRelaunch: async () => {
      relaunchRequested = true;
      // 用意の途中に始めたインストーラは、通常のインストーラも含めて、何もせずに終わる
      await staging?.done;
      const ready = findPending();
      return ready !== null && tryRelaunch(ready, RELAUNCH_BUSY_RETRIES);
    },
    switchOnStartup: async () => {
      const ready = findPending();
      if (ready === null) {
        return false;
      }
      const elapsed = Date.now() - ready.switchStartedAt;
      // 時計が戻されて負になったら、動いている切り替えは無いとみなす
      if (elapsed >= 0 && elapsed < SWITCH_IN_PROGRESS_MS) {
        return false;
      }
      // 開くのを待たせないよう、始められなければ試し直さずにそのまま開く
      return tryRelaunch(ready, 0);
    },
  };
};
