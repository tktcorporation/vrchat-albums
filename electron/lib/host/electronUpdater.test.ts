import type { UpdateCheckResult } from 'electron-updater';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { logger } from '../logger';
import {
  type AutoUpdaterSource,
  canAutoInstallUpdates,
  canInstallUpdatesOnQuit,
  createElectronUpdater,
  FORCE_QUIT_AFTER_INSTALL_MS,
} from './electronUpdater';
import type { HostUpdateStatus } from './types';

type Listener = (...args: unknown[]) => void;

/** 処理本体の終了を待たず、強制終了の待ちも走らせない偽物 */
const noPrepare = {
  prepareQuit: async () => {},
  forceQuit: () => {},
  schedule: () => {},
};

const noop = () => {};

const checkResult = (
  isUpdateAvailable: boolean,
  downloadPromise?: Promise<string[]>,
): UpdateCheckResult => {
  const updateInfo = {
    version: '1.2.3',
    releaseDate: '2026-01-01T00:00:00.000Z',
    files: [],
    path: 'app.exe',
    sha512: 'hash',
  };
  return {
    isUpdateAvailable,
    updateInfo,
    versionInfo: updateInfo,
    downloadPromise,
  };
};

/** イベントの購読を記録し、テストからイベントを起こせる偽物の autoUpdater */
const createFakeAutoUpdater = () => {
  const listeners = new Map<string, Listener>();
  const fake = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    on: (event: string, listener: Listener) => {
      listeners.set(event, listener);
      return fake;
    },
    checkForUpdates: vi.fn<() => Promise<UpdateCheckResult | null>>(),
    quitAndInstall: vi.fn(),
  };
  return {
    fake,
    autoUpdater: fake as unknown as AutoUpdaterSource,
    emit: (event: string, ...args: unknown[]) =>
      listeners.get(event)?.(...args),
  };
};

describe('canAutoInstallUpdates', () => {
  it('macOS では自動インストールできない', () => {
    expect(canAutoInstallUpdates('darwin')).toBe(false);
  });

  it('Windows / Linux では自動インストールできる', () => {
    expect(canAutoInstallUpdates('win32')).toBe(true);
    expect(canAutoInstallUpdates('linux')).toBe(true);
  });
});

describe('createElectronUpdater', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('macOS では自動でダウンロードせず、終了時にも入れない', () => {
    const { fake, autoUpdater } = createFakeAutoUpdater();
    createElectronUpdater(
      autoUpdater,
      noPrepare,
      null,
      noop,
      canAutoInstallUpdates('darwin'),
      canInstallUpdatesOnQuit('darwin'),
    );

    expect(fake.autoDownload).toBe(false);
    expect(fake.autoInstallOnAppQuit).toBe(false);
  });

  it('Windows では自動でダウンロードするが、開き直したアプリを巻き込まないよう終了時には入れない', () => {
    const { fake, autoUpdater } = createFakeAutoUpdater();
    createElectronUpdater(
      autoUpdater,
      noPrepare,
      null,
      noop,
      canAutoInstallUpdates('win32'),
      canInstallUpdatesOnQuit('win32'),
    );

    expect(fake.autoDownload).toBe(true);
    expect(fake.autoInstallOnAppQuit).toBe(false);
  });

  it('Linux では自動でダウンロードし、終了時にも入れる', () => {
    const { fake, autoUpdater } = createFakeAutoUpdater();
    createElectronUpdater(
      autoUpdater,
      noPrepare,
      null,
      noop,
      canAutoInstallUpdates('linux'),
      canInstallUpdatesOnQuit('linux'),
    );

    expect(fake.autoDownload).toBe(true);
    expect(fake.autoInstallOnAppQuit).toBe(true);
  });

  describe('更新の状態', () => {
    const setupStatus = (
      canAutoInstall: boolean,
      staged: Parameters<typeof createElectronUpdater>[2] = null,
    ) => {
      const env = createFakeAutoUpdater();
      const onStatusChange = vi.fn<(status: HostUpdateStatus) => void>();
      const updater = createElectronUpdater(
        env.autoUpdater,
        noPrepare,
        staged,
        onStatusChange,
        canAutoInstall,
      );
      return {
        ...env,
        updater,
        /** これまでに知らせた状態。届いた順 */
        reported: () => onStatusChange.mock.calls.map(([status]) => status),
      };
    };

    it('用意の間に次の版をダウンロードし終えたら、次の版の用意が済むまで待つ', async () => {
      const settle: Record<string, (value: boolean) => void> = {};
      const { emit, updater } = setupStatus(true, {
        stage: (_, version) =>
          new Promise((resolve) => {
            settle[version] = resolve;
          }),
        switchAndRelaunch: async () => false,
      });
      for (const version of ['1.2.3', '1.2.4']) {
        emit('update-available', { version });
        emit('update-downloaded', { version, downloadedFile: 'setup.exe' });
      }

      settle['1.2.3']?.(true);
      await Promise.resolve();
      await expect(updater.getStatus()).resolves.toMatchObject({
        status: 'downloading',
      });

      settle['1.2.4']?.(true);
      await vi.waitFor(() =>
        expect(updater.getStatus()).resolves.toEqual({
          status: 'downloaded',
          version: '1.2.4',
        }),
      );
    });

    it.each([true, false])(
      '裏での用意が終わるまでダウンロード中のままにし、できてもできなくても再起動で更新できるようにする（用意: %s）',
      async (prepared) => {
        let resolve: (value: boolean) => void = noop;
        const stage = vi.fn(
          () =>
            new Promise<boolean>((settle) => {
              resolve = settle;
            }),
        );
        const { emit, updater } = setupStatus(true, {
          stage,
          switchAndRelaunch: async () => false,
        });
        emit('update-available', { version: '1.2.3' });

        emit('update-downloaded', {
          version: '1.2.3',
          downloadedFile: 'C:\\pending\\setup.exe',
        });
        expect(stage).toHaveBeenCalledExactlyOnceWith(
          'C:\\pending\\setup.exe',
          '1.2.3',
        );
        await expect(updater.getStatus()).resolves.toMatchObject({
          status: 'downloading',
        });

        resolve(prepared);
        await vi.waitFor(() =>
          expect(updater.getStatus()).resolves.toEqual({
            status: 'downloaded',
            version: '1.2.3',
          }),
        );
      },
    );

    it('見つかった版のダウンロードの進み具合と完了を、変わるたびに知らせる', async () => {
      const { updater, emit, reported } = setupStatus(true);
      await expect(updater.getStatus()).resolves.toEqual({ status: 'none' });

      emit('update-available', { version: '1.2.3' });
      emit('download-progress', { percent: 41.8 });
      emit('download-progress', { percent: 41.9 });
      emit('download-progress', { percent: 100 });
      emit('update-downloaded', { version: '1.2.3' });

      expect(reported()).toEqual([
        { status: 'downloading', version: '1.2.3', percent: 0 },
        { status: 'downloading', version: '1.2.3', percent: 41 },
        { status: 'downloading', version: '1.2.3', percent: 100 },
        { status: 'downloaded', version: '1.2.3' },
      ]);
      await expect(updater.getStatus()).resolves.toEqual({
        status: 'downloaded',
        version: '1.2.3',
      });
    });

    it('自動インストールできない環境では、見つかった版を配布ページで入手できる状態にする', () => {
      const { emit, reported } = setupStatus(false);

      emit('update-available', { version: '1.2.3' });

      expect(reported()).toEqual([{ status: 'available', version: '1.2.3' }]);
    });

    it('ダウンロード中や済みのときに同じ版を確認し直しても、表示を戻さない', () => {
      const { emit, reported } = setupStatus(true);
      emit('update-available', { version: '1.2.3' });
      emit('download-progress', { percent: 50 });
      emit('update-available', { version: '1.2.3' });
      emit('update-downloaded', { version: '1.2.3' });
      emit('update-available', { version: '1.2.3' });

      expect(reported()).toEqual([
        { status: 'downloading', version: '1.2.3', percent: 0 },
        { status: 'downloading', version: '1.2.3', percent: 50 },
        { status: 'downloaded', version: '1.2.3' },
      ]);
    });

    it('ダウンロード済みの版より新しい版が見つかったら、そのダウンロードを表示する', () => {
      const { emit, reported } = setupStatus(true);
      emit('update-downloaded', { version: '1.2.3' });
      emit('update-available', { version: '1.3.0' });

      expect(reported().at(-1)).toEqual({
        status: 'downloading',
        version: '1.3.0',
        percent: 0,
      });
    });

    it('ダウンロードに失敗したら知らせ、確認し直すとダウンロード中に戻る', async () => {
      const { fake, updater, emit, reported } = setupStatus(true);
      let failDownload: (error: Error) => void = noop;
      fake.checkForUpdates.mockImplementation(async () => {
        emit('update-available', { version: '1.2.3' });
        return checkResult(
          true,
          new Promise((_resolve, reject) => {
            failDownload = reject;
          }),
        );
      });

      // 確認はダウンロードの完了を待たずに終わる
      await expect(updater.checkForUpdates()).resolves.toBe(true);
      failDownload(new Error('connection reset'));
      await vi.waitFor(() =>
        expect(reported().at(-1)).toEqual({
          status: 'failed',
          version: '1.2.3',
        }),
      );

      await updater.checkForUpdates();
      expect(reported().at(-1)).toEqual({
        status: 'downloading',
        version: '1.2.3',
        percent: 0,
      });
    });

    it('ダウンロード済みの版をダウンロードし直して失敗したら、入れられないので失敗にする', async () => {
      const { fake, updater, emit, reported } = setupStatus(true);
      emit('update-available', { version: '1.2.3' });
      emit('update-downloaded', { version: '1.2.3' });
      fake.checkForUpdates.mockImplementation(async () => {
        emit('update-available', { version: '1.2.3' });
        return checkResult(true, Promise.reject(new Error('404')));
      });

      await updater.checkForUpdates();

      await vi.waitFor(() =>
        expect(reported().at(-1)).toEqual({
          status: 'failed',
          version: '1.2.3',
        }),
      );
    });

    it('ファイルが揃った後の後始末だけが失敗しても、再起動して入れられるままにする', async () => {
      const { fake, updater, emit, reported } = setupStatus(true);
      fake.checkForUpdates.mockImplementation(async () => {
        emit('update-available', { version: '1.2.3' });
        emit('update-downloaded', { version: '1.2.3' });
        return checkResult(true, Promise.reject(new Error('EBUSY')));
      });

      await updater.checkForUpdates();
      await new Promise((resolve) => setImmediate(resolve));

      expect(reported().at(-1)).toEqual({
        status: 'downloaded',
        version: '1.2.3',
      });
    });

    it('ダウンロード中に別の確認だけが失敗しても、ダウンロードの表示は続ける', () => {
      const { emit, reported } = setupStatus(true);
      emit('update-available', { version: '1.2.3' });

      emit('error', new Error('network down'));

      expect(reported()).toHaveLength(1);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('network down'),
      );
    });

    it('失敗した版の配布が取り下げられたら、未検出に戻す', async () => {
      const { fake, updater, emit, reported } = setupStatus(true);
      fake.checkForUpdates.mockImplementation(async () => {
        emit('update-available', { version: '1.2.3' });
        return checkResult(true, Promise.reject(new Error('404')));
      });
      await updater.checkForUpdates();
      await vi.waitFor(() => expect(reported().at(-1)?.status).toBe('failed'));

      emit('update-not-available', { version: '1.0.0' });

      expect(reported().at(-1)).toEqual({ status: 'none' });
    });
  });

  it('更新が無いとき、更新の仕組みが動かない環境では、見つからなかったと返す', async () => {
    const { fake, autoUpdater } = createFakeAutoUpdater();
    const updater = createElectronUpdater(
      autoUpdater,
      noPrepare,
      null,
      noop,
      true,
    );

    fake.checkForUpdates.mockResolvedValueOnce(checkResult(false));
    await expect(updater.checkForUpdates()).resolves.toBe(false);
    fake.checkForUpdates.mockResolvedValueOnce(null);
    await expect(updater.checkForUpdates()).resolves.toBe(false);
  });

  it('quitAndInstall は autoUpdater の quitAndInstall を呼ぶ', async () => {
    const { fake, autoUpdater } = createFakeAutoUpdater();
    const updater = createElectronUpdater(
      autoUpdater,
      noPrepare,
      null,
      noop,
      true,
    );

    await updater.quitAndInstall();

    expect(fake.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it('quitAndInstall は処理本体の終了を待ってから autoUpdater に渡す', async () => {
    const { fake, autoUpdater } = createFakeAutoUpdater();
    const order: string[] = [];
    let finishPrepare: () => void = () => {};
    const prepareQuit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          order.push('prepare');
          finishPrepare = () => {
            order.push('prepared');
            resolve();
          };
        }),
    );
    fake.quitAndInstall.mockImplementation(() => {
      order.push('quitAndInstall');
    });
    const updater = createElectronUpdater(
      autoUpdater,
      { ...noPrepare, prepareQuit },
      null,
      noop,
      true,
    );

    const installing = updater.quitAndInstall();
    await Promise.resolve();
    expect(fake.quitAndInstall).not.toHaveBeenCalled();

    finishPrepare();
    await installing;

    expect(order).toEqual(['prepare', 'prepared', 'quitAndInstall']);
  });

  describe('インストーラを起動できなかったとき', () => {
    /** 待ちを記録し、テストから呼び出せる schedule */
    const createSchedule = () => {
      const scheduled: { callback: () => void; delayMs: number }[] = [];
      return {
        scheduled,
        schedule: (callback: () => void, delayMs: number) => {
          scheduled.push({ callback, delayMs });
        },
      };
    };

    it('待ちの上限を過ぎてもアプリが残っていれば、アプリを終える', async () => {
      const { autoUpdater } = createFakeAutoUpdater();
      const forceQuit = vi.fn();
      const { scheduled, schedule } = createSchedule();
      const updater = createElectronUpdater(
        autoUpdater,
        { ...noPrepare, forceQuit, schedule },
        null,
        noop,
        true,
      );

      await updater.quitAndInstall();
      expect(forceQuit).not.toHaveBeenCalled();
      expect(scheduled.map(({ delayMs }) => delayMs)).toEqual([
        FORCE_QUIT_AFTER_INSTALL_MS,
      ]);

      expect(logger.error).not.toHaveBeenCalled();

      scheduled[0]?.callback();
      expect(forceQuit).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it.each([
      { switched: true, installed: 0, forced: 1 },
      { switched: false, installed: 1, forced: 0 },
    ])(
      '用意が済んでいれば切り替えて開き直し、無ければインストーラで入れる（$switched）',
      async ({ switched, installed, forced }) => {
        const { fake, autoUpdater } = createFakeAutoUpdater();
        const order: string[] = [];
        const forceQuit = vi.fn();
        const switchAndRelaunch = vi.fn(async () => {
          order.push('switch');
          return switched;
        });
        const updater = createElectronUpdater(
          autoUpdater,
          {
            ...noPrepare,
            prepareQuit: async () => {
              order.push('prepare');
            },
            forceQuit,
          },
          { stage: async () => true, switchAndRelaunch },
          noop,
          true,
        );

        await updater.quitAndInstall();

        expect(order).toEqual(['prepare', 'switch']);
        expect(fake.quitAndInstall).toHaveBeenCalledTimes(installed);
        expect(forceQuit).toHaveBeenCalledTimes(forced);
      },
    );

    it('インストールを渡した後に error が届いたら、待たずにアプリを終える', async () => {
      const { fake, autoUpdater, emit } = createFakeAutoUpdater();
      const forceQuit = vi.fn();
      const updater = createElectronUpdater(
        autoUpdater,
        { ...noPrepare, forceQuit },
        null,
        noop,
        true,
        true,
      );

      await updater.quitAndInstall();
      const cause = new Error('installer not found');
      emit('error', cause);

      expect(forceQuit).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith({
        message: expect.objectContaining({ cause }),
      });
      // 終了のときの自動インストールで、同じ失敗を繰り返さない
      expect(fake.autoInstallOnAppQuit).toBe(false);
    });

    it('インストールを頼む前の error（更新の確認の失敗など）ではアプリを終えない', () => {
      const { autoUpdater, emit } = createFakeAutoUpdater();
      const forceQuit = vi.fn();
      createElectronUpdater(
        autoUpdater,
        { ...noPrepare, forceQuit },
        null,
        noop,
        true,
      );

      emit('error', new Error('network down'));

      expect(forceQuit).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    });
  });
});
