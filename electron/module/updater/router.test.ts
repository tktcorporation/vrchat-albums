import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { type HostUpdater, registerHost } from '../../lib/host';
import { createTestHost } from '../../lib/host/testHost';
import { createHostRpcClient } from '../../lib/hostRpc/client';
import { logger } from '../../lib/logger';
import { eventEmitter } from '../../trpc';
import { UPDATE_STATUS_CHANNEL, updaterRouter } from './router';

const caller = updaterRouter.createCaller({ eventEmitter });

describe('updaterRouter', () => {
  afterEach(() => {
    registerHost(createTestHost());
    vi.clearAllMocks();
  });

  it('subscribeStatus は接続した時点の状態を送り、以後は知らされるたびに送る', async () => {
    registerHost(
      createTestHost({
        updater: {
          getStatus: async () => ({
            status: 'downloading',
            version: '1.2.3',
            percent: 40,
          }),
        },
      }),
    );
    const abort = new AbortController();
    const statuses = await updaterRouter
      .createCaller({ eventEmitter }, { signal: abort.signal })
      .subscribeStatus();
    const iterator = statuses[Symbol.asyncIterator]();

    await expect(iterator.next()).resolves.toMatchObject({
      value: { status: 'downloading', version: '1.2.3', percent: 40 },
    });

    eventEmitter.emit(UPDATE_STATUS_CHANNEL, {
      status: 'downloaded',
      version: '1.2.3',
    });
    await expect(iterator.next()).resolves.toMatchObject({
      value: { status: 'downloaded', version: '1.2.3' },
    });

    abort.abort();
    await expect(iterator.next()).resolves.toMatchObject({ done: true });
    expect(eventEmitter.listenerCount(UPDATE_STATUS_CHANNEL)).toBe(0);
  });

  it.each([
    [true, 'found'],
    [false, 'upToDate'],
  ])(
    'checkForUpdates は、新しい版の有無 %s を %s と返す',
    async (found, outcome) => {
      registerHost(
        createTestHost({ updater: { checkForUpdates: async () => found } }),
      );

      await expect(caller.checkForUpdates()).resolves.toBe(outcome);
    },
  );

  it('checkForUpdates は確認の失敗をログに残し、エラーにせず失敗として返す', async () => {
    registerHost(
      createTestHost({
        updater: {
          checkForUpdates: async () => {
            throw new Error('network down');
          },
        },
      }),
    );

    await expect(caller.checkForUpdates()).resolves.toBe('failed');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('network down'),
    );
  });

  it('quitAndInstall は殻の quitAndInstall を呼ぶ', async () => {
    const quitAndInstall = vi.fn<HostUpdater['quitAndInstall']>(async () => {});
    registerHost(createTestHost({ updater: { quitAndInstall } }));

    await caller.quitAndInstall();

    expect(quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it('更新のために処理本体が自分から終わるときは、エラーとして記録しない', async () => {
    // main は処理本体が終わるまで答えないので、応答待ちのまま接続が閉じる
    const hostRpc = createHostRpcClient({
      send: vi.fn(),
      onMessage: () => () => {},
    });
    registerHost({ ...createTestHost(), updater: hostRpc.updater });

    void caller.quitAndInstall();
    await new Promise((resolve) => setTimeout(resolve, 0));
    hostRpc.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('更新を始められなかったら、エラーとして記録する', async () => {
    registerHost(
      createTestHost({
        updater: {
          quitAndInstall: async () => {
            throw new Error('installer is missing');
          },
        },
      }),
    );

    await expect(caller.quitAndInstall()).rejects.toThrow(
      'installer is missing',
    );
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('installer is missing'),
      }),
    );
  });
});
