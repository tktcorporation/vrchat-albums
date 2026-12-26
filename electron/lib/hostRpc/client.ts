/**
 * 処理本体（utilityProcess）が使う殻の操作を、main プロセスへの要求として実装する（取り決めは `./protocol.ts`）。
 */
import type { MessageChannel } from '../../../shared/trpcTransport';
import type { HostShell, HostUpdater } from '../host/types';
import {
  type HostRequest,
  HostResponseSchema,
  type HostRpcArgs,
  type HostRpcMethod,
  type HostRpcResult,
} from './protocol';

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

export interface HostRpcClient {
  readonly shell: HostShell;
  readonly updater: HostUpdater;
  /**
   * 処理本体が自分から終わるときに、main との接続を閉じる。
   *
   * 閉じた後は、応答待ちの要求にも新しい要求にも、結果を返さない（Promise は決まらないまま残る）。
   * 残りはプロセスの終了だけなので、待っている側を先へ進ませる理由が無い。失敗として返すと、
   * 自分を終わらせる操作（`updater.quitAndInstall`）が必ず失敗したことになり、正常な終了がエラーとして記録される。
   * 処理本体が落ちたときはここを通らず、main が予期しない終了として記録する（`backendProcess/supervisor.ts`）。
   */
  dispose(): void;
}

/**
 * main へ殻の操作を頼む `HostShell` と `HostUpdater` を作る。
 *
 * 応答の値は main が実際の実装の戻り値をそのまま返したもので、main は信頼できる相手なので、
 * 値の形は確かめずに操作の戻り値の型として扱う。応答の枠（ID と成否）だけを確かめる。
 * 同じ通信路には応答以外（起動・終了の指示）も流れるので、応答の形でない値は無視する。
 */
export const createHostRpcClient = (
  channel: MessageChannel<HostRequest, unknown>,
): HostRpcClient => {
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let disposed = false;

  const stopListening = channel.onMessage((raw) => {
    const response = HostResponseSchema.safeParse(raw);
    if (!response.success) {
      return;
    }
    const waiting = pending.get(response.data.id);
    if (waiting === undefined) {
      return;
    }
    pending.delete(response.data.id);
    if (response.data.ok) {
      waiting.resolve(response.data.value);
    } else {
      waiting.reject(new Error(response.data.message));
    }
  });

  const call = <M extends HostRpcMethod>(
    method: M,
    ...args: HostRpcArgs<M>
  ): Promise<HostRpcResult<M>> => {
    if (disposed) {
      return new Promise(() => {});
    }
    const id = nextId;
    nextId += 1;
    return new Promise<HostRpcResult<M>>((resolve, reject) => {
      pending.set(id, {
        // main は method の実装の戻り値をそのまま返す
        resolve: (value) => resolve(value as HostRpcResult<M>),
        reject,
      });
      // method と args の対応は call の型引数が保証する
      channel.send({ kind: 'hostRequest', id, method, args } as HostRequest);
    });
  };

  const shell: HostShell = {
    openPath: (targetPath) => call('shell.openPath', targetPath),
    trashItem: (targetPath) => call('shell.trashItem', targetPath),
    photoRemoved: (photoId) => call('shell.photoRemoved', photoId),
    holdDragFiles: (filePaths) => call('shell.holdDragFiles', [...filePaths]),
    openExternal: (url) => call('shell.openExternal', url),
    showOpenDialog: (properties) => call('shell.showOpenDialog', properties),
    showSaveDialog: (options) => call('shell.showSaveDialog', options),
    writeClipboardImageFromPngFile: (pngPath) =>
      call('shell.writeClipboardImageFromPngFile', pngPath),
    writeClipboardText: (text) => call('shell.writeClipboardText', text),
    notify: (notification) => call('shell.notify', notification),
    getOpenAtLogin: () => call('shell.getOpenAtLogin'),
    setOpenAtLogin: (openAtLogin) => call('shell.setOpenAtLogin', openAtLogin),
    reloadWindow: () => call('shell.reloadWindow'),
    onTermsAccepted: () => call('shell.onTermsAccepted'),
  };

  const updater: HostUpdater = {
    checkForUpdates: () => call('updater.checkForUpdates'),
    quitAndInstall: () => call('updater.quitAndInstall'),
    getStatus: () => call('updater.getStatus'),
  };

  return {
    shell,
    updater,
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      stopListening();
      pending.clear();
    },
  };
};
