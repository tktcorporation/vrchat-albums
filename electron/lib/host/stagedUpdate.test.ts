import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { logger } from '../logger';
import {
  createStagedUpdate,
  MAX_RELAUNCH_ATTEMPTS,
  SWITCH_IN_PROGRESS_MS,
} from './stagedUpdate';

let work: string;
let installDir: string;
let installerPath: string;

/** インストーラが、アプリの終わりを待ち始めたときに書く印 */
const acknowledge = () => {
  fs.writeFileSync(
    path.join(`${installDir}.next`, `switching-${process.pid}`),
    '',
  );
};

/** 起動した引数を記録するインストーラの偽物。展開は `extract` が、終わり方はテストが決める */
const setup = ({
  currentVersion = '1.0.0',
  pid = 1 as number | undefined,
  /** 切り替えを頼まれたインストーラの振る舞い。普通は待ち始めた印を書く */
  onSwitch = (_child: EventEmitter): void => acknowledge(),
} = {}) => {
  const children: (EventEmitter & { kill: ReturnType<typeof vi.fn> })[] = [];
  const spawnInstaller = vi.fn(
    (_installerPath: string, args: readonly string[]) => {
      const child = Object.assign(new EventEmitter(), { pid, kill: vi.fn() });
      children.push(child);
      if (args.includes('--switch-update')) {
        queueMicrotask(() => onSwitch(child));
      }
      return child as unknown as ChildProcess;
    },
  );
  const staged = createStagedUpdate({
    installDir,
    currentVersion,
    fs,
    spawnInstaller,
  });
  return {
    staged,
    children,
    argsOf: (index: number) => spawnInstaller.mock.calls[index]?.[1],
    spawnInstaller,
  };
};

const extract = () => {
  fs.mkdirSync(path.join(`${installDir}.next`, 'resources'), {
    recursive: true,
  });
  fs.writeFileSync(path.join(`${installDir}.next`, 'app.exe'), 'new');
  fs.writeFileSync(path.join(`${installDir}.next`, 'resources/app.asar'), 'a');
};

const spawned = (env: ReturnType<typeof setup>, count: number) =>
  vi.waitFor(() => expect(env.children.length).toBe(count), { timeout: 5000 });

/** 別のインストーラが動いているときの終わり方 */
const busy = (child: EventEmitter) => {
  child.emit('exit', 2);
};

/** 用意が最後まで済んだ状態にする */
const stageAll = async (env: ReturnType<typeof setup>, version = '1.1.0') => {
  const started = env.children.length;
  const done = env.staged.stage(installerPath, version);
  await vi.waitFor(() => expect(env.children.length).toBe(started + 1));
  extract();
  env.children.at(-1)?.emit('exit', 0);
  return done;
};

beforeEach(() => {
  vi.clearAllMocks();
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-update-'));
  installDir = path.join(work, 'app');
  installerPath = path.join(work, 'setup.exe');
  fs.mkdirSync(installDir);
  fs.writeFileSync(installerPath, '');
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(work, { recursive: true, force: true });
});

describe('用意', () => {
  it('インストーラに展開させ、済んだら閉じたときに切り替える', async () => {
    const env = setup();
    env.staged.switchOnQuit();
    expect(env.spawnInstaller).not.toHaveBeenCalled();

    await expect(stageAll(env)).resolves.toBe(true);
    expect(env.argsOf(0)).toEqual(['/S', '--stage-update']);

    env.staged.switchOnQuit();
    expect(env.argsOf(1)).toEqual([
      '/S',
      '--switch-update',
      `--wait-pid=${process.pid}`,
    ]);
  });

  it('展開に失敗したら切り替えない', async () => {
    const env = setup();
    const done = env.staged.stage(installerPath, '1.1.0');
    await spawned(env, 1);
    extract();
    env.children[0]?.emit('exit', 3);

    await expect(done).resolves.toBe(false);
    await expect(env.staged.switchAndRelaunch()).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('前に閉じたアプリの用意がまだ動いていて始められなければ、終わるまで試し直す', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const env = setup();
    const done = env.staged.stage(installerPath, '1.1.0');
    const busyCount = 20;
    await vi.advanceTimersByTimeAsync(0);
    for (let index = 0; index < busyCount; index += 1) {
      env.children[index]?.emit('exit', 2);
      await vi.advanceTimersByTimeAsync(2_000);
    }
    expect(env.children).toHaveLength(busyCount + 1);
    extract();
    env.children[busyCount]?.emit('exit', 0);

    await expect(done).resolves.toBe(true);
  });

  it.each([
    [
      'その場で失敗する',
      () => {
        throw new Error('UNKNOWN');
      },
    ],
    [
      '後から error が届く',
      () => {
        const child = Object.assign(new EventEmitter(), { pid: undefined });
        queueMicrotask(() => child.emit('error', new Error('ENOENT')));
        return child as unknown as ChildProcess;
      },
    ],
  ])(
    'インストーラを起動できなければ、できなかったと返す（%s）',
    async (_, spawnInstaller) => {
      const staged = createStagedUpdate({
        installDir,
        currentVersion: '1.0.0',
        fs,
        spawnInstaller,
      });

      await expect(staged.stage(installerPath, '1.1.0')).resolves.toBe(false);
    },
  );

  it('途中でアプリを閉じたら切り替えない。前の版の用意があった場合も同じ', async () => {
    const env = setup();
    await stageAll(env, '1.1.0');
    void env.staged.stage(installerPath, '1.2.0');
    await spawned(env, 2);

    env.staged.switchOnQuit();

    expect(env.spawnInstaller).toHaveBeenCalledTimes(2);
  });

  it('同じ版の用意は重ねて始めず、済んでいれば次の起動でも使う', async () => {
    const env = setup();
    const first = env.staged.stage(installerPath, '1.1.0');
    const second = env.staged.stage(installerPath, '1.1.0');
    await spawned(env, 1);
    extract();
    env.children[0]?.emit('exit', 0);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(env.spawnInstaller).toHaveBeenCalledTimes(1);

    const next = setup();
    await expect(next.staged.stage(installerPath, '1.1.0')).resolves.toBe(true);
    expect(next.spawnInstaller).not.toHaveBeenCalled();
  });

  it('別の版の用意が進んでいれば、終わるのを待ってから新しい版を用意する', async () => {
    const env = setup();
    void env.staged.stage(installerPath, '1.1.0');
    await spawned(env, 1);
    const newer = env.staged.stage(installerPath, '1.2.0');
    extract();
    env.children[0]?.emit('exit', 0);
    await spawned(env, 2);
    env.children[1]?.emit('exit', 0);

    await expect(newer).resolves.toBe(true);
    expect(env.children[0]?.kill).not.toHaveBeenCalled();
    // 用意した版が今の版なら、切り替えるものは無い
    await expect(
      setup({ currentVersion: '1.2.0' }).staged.switchAndRelaunch(),
    ).resolves.toBe(false);
  });
});

describe('「再起動して更新」', () => {
  it('インストーラが待ち始めたのを確かめて切り替えさせ、その後の終了で重ねて始めない', async () => {
    const env = setup();
    await stageAll(env);

    await expect(env.staged.switchAndRelaunch()).resolves.toBe(true);
    env.staged.switchOnQuit();

    expect(env.spawnInstaller).toHaveBeenCalledTimes(2);
    expect(env.argsOf(1)).toContain('--relaunch');
  });

  it('前に閉じたときの切り替えがまだ動いていれば、終わるのを待って始める', async () => {
    let calls = 0;
    const env = setup({
      onSwitch: (child) => {
        calls += 1;
        if (calls === 1) {
          busy(child);
        } else {
          acknowledge();
        }
      },
    });
    await stageAll(env);

    await expect(env.staged.switchAndRelaunch()).resolves.toBe(true);
    expect(calls).toBe(2);
  });

  it('用意の途中なら、終わるのを待って切り替える', async () => {
    const env = setup();
    void env.staged.stage(installerPath, '1.1.0');
    await spawned(env, 1);
    const relaunched = env.staged.switchAndRelaunch();
    extract();
    env.children[0]?.emit('exit', 0);

    await expect(relaunched).resolves.toBe(true);
    expect(env.argsOf(1)).toContain('--relaunch');
  });

  it('始められずに通常のインストーラに任せたら、終了のときに重ねて始めない', async () => {
    const env = setup();
    await stageAll(env);
    env.spawnInstaller.mockImplementationOnce(() => {
      throw new Error('UNKNOWN');
    });

    await expect(env.staged.switchAndRelaunch()).resolves.toBe(false);
    env.staged.switchOnQuit();

    expect(env.spawnInstaller).toHaveBeenCalledTimes(2);
  });

  it('インストーラが消えていれば切り替えない', async () => {
    const env = setup();
    await stageAll(env);
    fs.rmSync(installerPath);

    await expect(env.staged.switchAndRelaunch()).resolves.toBe(false);
    await expect(env.staged.switchOnStartup()).resolves.toBe(false);
  });
});

describe('起動のとき', () => {
  it('閉じたときに切り替えられなかった用意があれば、切り替えて開き直す', async () => {
    await stageAll(setup());
    const next = setup();

    await expect(next.staged.switchOnStartup()).resolves.toBe(true);
    expect(next.argsOf(0)).toContain('--relaunch');
  });

  it('用意が無ければ、または今の版のものなら、そのまま開く', async () => {
    await expect(setup().staged.switchOnStartup()).resolves.toBe(false);

    await stageAll(setup());
    await expect(
      setup({ currentVersion: '1.1.0' }).staged.switchOnStartup(),
    ).resolves.toBe(false);
  });

  it('インストーラが何もせずに終わったら、アプリを終えずにそのまま開く', async () => {
    await stageAll(setup());

    await expect(
      setup({ onSwitch: busy }).staged.switchOnStartup(),
    ).resolves.toBe(false);
  });

  it('閉じたときの切り替えがまだ動いている間に開き直されたら、そのまま開く', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const env = setup();
    await stageAll(env);
    env.staged.switchOnQuit();

    vi.advanceTimersByTime(SWITCH_IN_PROGRESS_MS - 1);
    await expect(setup().staged.switchOnStartup()).resolves.toBe(false);

    vi.advanceTimersByTime(1);
    await expect(setup().staged.switchOnStartup()).resolves.toBe(true);
  });

  it('続けて入れ替わらなければエラーを残して諦め、その版は用意し直さず通常のインストーラに任せる', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await stageAll(setup());
    for (let attempt = 0; attempt < MAX_RELAUNCH_ATTEMPTS; attempt += 1) {
      await expect(setup().staged.switchOnStartup()).resolves.toBe(true);
      vi.advanceTimersByTime(SWITCH_IN_PROGRESS_MS);
    }

    for (let launch = 0; launch < 2; launch += 1) {
      const env = setup();
      await expect(env.staged.switchOnStartup()).resolves.toBe(false);
      await expect(env.staged.stage(installerPath, '1.1.0')).resolves.toBe(
        false,
      );
      await expect(env.staged.switchAndRelaunch()).resolves.toBe(false);
      env.staged.switchOnQuit();
      expect(env.spawnInstaller).not.toHaveBeenCalled();
    }
    expect(logger.error).toHaveBeenCalledTimes(1);

    await expect(stageAll(setup(), '1.2.0')).resolves.toBe(true);
  });
});
