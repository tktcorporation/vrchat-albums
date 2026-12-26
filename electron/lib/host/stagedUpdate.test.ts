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
  MAX_STARTUP_ATTEMPTS,
  SWITCH_IN_PROGRESS_MS,
} from './stagedUpdate';

let work: string;
let installDir: string;
let installerPath: string;

/** 起動した引数を記録するインストーラの偽物。展開は `extract` が、終わり方はテストが決める */
const setup = ({
  currentVersion = '1.0.0',
  pid = 1 as number | undefined,
} = {}) => {
  const children: (EventEmitter & { kill: ReturnType<typeof vi.fn> })[] = [];
  const spawnInstaller = vi.fn(
    (_installerPath: string, _args: readonly string[]) => {
      const child = Object.assign(new EventEmitter(), { pid, kill: vi.fn() });
      children.push(child);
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

/** 用意が最後まで済んだ状態にする */
const stageAll = async (env: ReturnType<typeof setup>, version = '1.1.0') => {
  const done = env.staged.stage(installerPath, version);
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
  it('インストーラに展開させ、済んだら閉じたときに切り替えられる', async () => {
    const env = setup();
    expect(env.staged.startSwitch({ relaunch: false })).toBe(false);

    await expect(stageAll(env)).resolves.toBe(true);

    expect(env.argsOf(0)).toEqual(['/S', '--stage-update']);
    expect(env.staged.startSwitch({ relaunch: false })).toBe(true);
    expect(env.argsOf(1)).toEqual([
      '/S',
      '--switch-update',
      `--wait-pid=${process.pid}`,
    ]);
  });

  it('展開に失敗したら切り替えない', async () => {
    const env = setup();
    const done = env.staged.stage(installerPath, '1.1.0');
    extract();
    env.children[0]?.emit('exit', 2);

    await expect(done).resolves.toBe(false);
    expect(env.staged.startSwitch({ relaunch: true })).toBe(false);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('インストーラを起動できなければ、できなかったと返す', async () => {
    const env = setup({ pid: undefined });
    const done = env.staged.stage(installerPath, '1.1.0');
    env.children[0]?.emit('error', new Error('ENOENT'));

    await expect(done).resolves.toBe(false);
  });

  it('途中でアプリを閉じたら止め、切り替えない', () => {
    const env = setup();
    void env.staged.stage(installerPath, '1.1.0');
    extract();

    env.staged.cancelStaging();

    expect(env.children[0]?.kill).toHaveBeenCalledTimes(1);
    expect(env.staged.startSwitch({ relaunch: false })).toBe(false);
  });

  it('同じ版の用意は重ねて始めず、済んでいれば次の起動でも使う', async () => {
    const env = setup();
    void env.staged.stage(installerPath, '1.1.0');
    await stageAll(env);
    expect(env.spawnInstaller).toHaveBeenCalledTimes(1);

    const next = setup();
    await expect(next.staged.stage(installerPath, '1.1.0')).resolves.toBe(true);
    expect(next.spawnInstaller).not.toHaveBeenCalled();
  });
});

describe('切り替え', () => {
  it('「再起動して更新」では切り替えた後に開き直させ、その後の終了で重ねて始めない', async () => {
    const env = setup();
    await stageAll(env);

    expect(env.staged.startSwitch({ relaunch: true })).toBe(true);
    expect(env.staged.startSwitch({ relaunch: false })).toBe(true);

    expect(env.spawnInstaller).toHaveBeenCalledTimes(2);
    expect(env.argsOf(1)).toContain('--relaunch');
  });

  it('インストーラが消えていれば切り替えない', async () => {
    const env = setup();
    await stageAll(env);
    fs.rmSync(installerPath);

    expect(env.staged.startSwitch({ relaunch: false })).toBe(false);
    expect(env.staged.switchOnStartup()).toBe(false);
  });
});

describe('起動のとき', () => {
  it('閉じたときに切り替えられなかった用意があれば、切り替えて開き直す', async () => {
    await stageAll(setup());
    const next = setup();

    expect(next.staged.switchOnStartup()).toBe(true);
    expect(next.argsOf(0)).toContain('--relaunch');
  });

  it('用意が無ければ、または今の版のものなら、そのまま開く', async () => {
    expect(setup().staged.switchOnStartup()).toBe(false);

    await stageAll(setup());
    expect(setup({ currentVersion: '1.1.0' }).staged.switchOnStartup()).toBe(
      false,
    );
  });

  it('閉じたときの切り替えがまだ動いている間に開き直されたら、そのまま開く', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const env = setup();
    await stageAll(env);
    env.staged.startSwitch({ relaunch: false });

    vi.advanceTimersByTime(SWITCH_IN_PROGRESS_MS - 1);
    expect(setup().staged.switchOnStartup()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(setup().staged.switchOnStartup()).toBe(true);
  });

  it('続けて切り替わらなければ諦めてエラーを残し、以後はそのまま開く', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await stageAll(setup());
    for (let attempt = 0; attempt < MAX_STARTUP_ATTEMPTS; attempt += 1) {
      expect(setup().staged.switchOnStartup()).toBe(true);
      vi.advanceTimersByTime(SWITCH_IN_PROGRESS_MS);
    }

    expect(setup().staged.switchOnStartup()).toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(setup().staged.switchOnStartup()).toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
