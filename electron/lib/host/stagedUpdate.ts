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

const ReadySchema = z.object({
  version: z.string(),
  installerPath: z.string(),
  /** 最後に切り替えを始めた時刻（Date.now）。まだなら 0 */
  switchStartedAt: z.number(),
  /** 起動のときに切り替えを始めた回数 */
  startupAttempts: z.number(),
});

type Ready = z.infer<typeof ReadySchema>;

/**
 * 始めた切り替えが、まだ動いているかもしれない時間。
 *
 * 閉じたときの切り替えの途中で開き直されたアプリが、起動のときの切り替えを始めると、先の切り替えと重なって
 * 後の方は何もせずに終わる。すると、開き直す役がいないままアプリが消える。インストーラの待ち時間
 * （アプリの終了 15 秒、名前の変更 5 秒）より長くとる。
 */
export const SWITCH_IN_PROGRESS_MS = 60_000;

/** 起動のときの切り替えをこの回数試しても入れ替わらなければ、用意を捨てて通常のインストーラに任せる */
export const MAX_STARTUP_ATTEMPTS = 2;

export interface StagedUpdate {
  /** 新しい版を用意する。用意できたら true。できなければ、更新は通常のインストーラで行う */
  readonly stage: (installerPath: string, version: string) => Promise<boolean>;
  /**
   * 用意があれば、アプリが終わるのを待って入れ替える処理を始める。始めたら true を返すので、呼び出し側はアプリを終える
   */
  readonly startSwitch: (options: { readonly relaunch: boolean }) => boolean;
  /**
   * 前回の終了で切り替わらなかった用意があれば、切り替えて開き直す処理を始める。
   * 二重起動でないことを確かめた後、ウィンドウを出す前に呼ぶ。true ならアプリを終える
   */
  readonly switchOnStartup: () => boolean;
  /** 用意の途中なら止める。アプリを終えるときに呼ぶ */
  readonly cancelStaging: () => void;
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
 * インストーラを起動する。アプリが終わった後も動き続け、アプリの負荷の邪魔をしないよう優先度を下げる。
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

const toError = (cause: unknown): Error =>
  cause instanceof Error ? cause : new Error(String(cause));

export const createStagedUpdate = ({
  installDir,
  currentVersion,
  fs,
  spawnInstaller = spawnDetached,
}: StagedUpdateDeps): StagedUpdate => {
  const nextDir = `${installDir}.next`;
  const readyPath = path.join(nextDir, READY_FILE);
  /** 進行中の用意。同じ版の用意を重ねて始めない */
  let staging: {
    readonly version: string;
    readonly child: ChildProcess;
    readonly done: Promise<boolean>;
  } | null = null;
  let switching = false;

  const readReady = (): Ready | null =>
    Effect.runSync(
      Effect.try(() =>
        ReadySchema.parse(JSON.parse(fs.readFileSync(readyPath, 'utf8'))),
      ).pipe(
        // 用意が無いのが普通の状態。壊れた印も、用意が無いのと同じに扱う
        Effect.orElseSucceed(() => null),
      ),
    );

  /** 切り替えられる用意。インストーラは electron-updater が消すことがある */
  const findPending = (): Ready | null => {
    const ready = readReady();
    return ready !== null &&
      ready.version !== currentVersion &&
      fs.existsSync(ready.installerPath)
      ? ready
      : null;
  };

  const waitForExit = (child: ChildProcess): Promise<number | null> =>
    new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code));
    });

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

  const runStage = async (
    child: ChildProcess,
    installerPath: string,
    version: string,
  ): Promise<void> => {
    const code = await waitForExit(child);
    if (code !== 0) {
      throw new Error(`The installer exited with ${code}`);
    }
    await flush();
    const ready: Ready = {
      version,
      installerPath,
      switchStartedAt: 0,
      startupAttempts: 0,
    };
    await fs.promises.writeFile(readyPath, JSON.stringify(ready), {
      flush: true,
    });
  };

  const stage: StagedUpdate['stage'] = (installerPath, version) => {
    if (staging?.version === version) {
      return staging.done;
    }
    if (findPending()?.version === version) {
      return Promise.resolve(true);
    }
    staging?.child.kill();
    const child = spawnInstaller(installerPath, ['/S', '--stage-update']);
    if (child.pid !== undefined) {
      const { pid } = child;
      Effect.runSync(
        Effect.try(() =>
          os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL),
        ).pipe(Effect.ignore),
      );
    }
    const done = Effect.runPromise(
      Effect.tryPromise({
        try: () => runStage(child, installerPath, version),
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
      if (staging?.child === child) {
        staging = null;
      }
    });
    staging = { version, child, done };
    return done;
  };

  const start = (ready: Ready, relaunch: boolean): boolean =>
    Effect.runSync(
      Effect.try({
        try: () => {
          // 始めたことを残せなければ始めない。残らないと、起動のたびに切り替えを繰り返しうる
          fs.writeFileSync(
            readyPath,
            JSON.stringify({ ...ready, switchStartedAt: Date.now() }),
          );
          const child = spawnInstaller(ready.installerPath, [
            '/S',
            '--switch-update',
            `--wait-pid=${process.pid}`,
            ...(relaunch ? ['--relaunch'] : []),
          ]);
          // 起動できないときは pid が無く、後から error も届く。受け取らないと未処理の例外になる
          child.on('error', () => {});
          switching = child.pid !== undefined;
          return switching;
        },
        catch: toError,
      }).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            logger.warn(
              `更新の切り替えを始められませんでした: ${error.message}`,
            );
            return false;
          }),
        ),
      ),
    );

  return {
    stage,
    startSwitch: ({ relaunch }) => {
      if (switching) {
        return true;
      }
      const ready = findPending();
      return ready !== null && start(ready, relaunch);
    },
    switchOnStartup: () => {
      const ready = findPending();
      if (
        ready === null ||
        Date.now() - ready.switchStartedAt < SWITCH_IN_PROGRESS_MS
      ) {
        return false;
      }
      if (ready.startupAttempts >= MAX_STARTUP_ATTEMPTS) {
        logger.error({
          message: new Error('The staged update could not be switched in'),
        });
        // 印だけを消す。残りのファイルは次の用意が消す
        fs.rmSync(readyPath, { force: true });
        return false;
      }
      return start(
        { ...ready, startupAttempts: ready.startupAttempts + 1 },
        true,
      );
    },
    cancelStaging: () => {
      staging?.child.kill();
    },
  };
};
