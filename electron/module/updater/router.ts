import { Effect } from 'effect';

import { createEventQueue } from '../../lib/eventQueue';
import type { HostUpdateStatus } from '../../lib/host';
import { eventEmitter, procedure, router } from '../../trpc';
import * as updaterService from './service';

/** 殻が知らせた更新の状態（`HostUpdateStatus`）を、処理本体の中で購読者へ配るイベントの名前 */
export const UPDATE_STATUS_CHANNEL = 'updateStatus';

/** 利用者へ見せる、更新の確認の結果 */
type UpdateCheckOutcome = 'found' | 'upToDate' | 'failed';

export const updaterRouter = router({
  /**
   * 新しい版を確かめる。自動インストールできる環境では、見つかった版のダウンロードも始まる。
   * 見つかった後の進み具合は `subscribeStatus` に届く。
   */
  checkForUpdates: procedure.mutation((): Promise<UpdateCheckOutcome> =>
    Effect.runPromise(
      updaterService.checkForUpdates().pipe(
        Effect.match({
          onSuccess: (found): UpdateCheckOutcome =>
            found ? 'found' : 'upToDate',
          // 失敗しても使い続けられるので、エラーにはせず結果として返す
          onFailure: (): UpdateCheckOutcome => 'failed',
        }),
      ),
    ),
  ),

  quitAndInstall: procedure.mutation(async () => {
    await updaterService.quitAndInstall();
  }),

  /** 更新の状態を購読する。接続した時点の状態を最初に送り、以後は変わるたびに送る */
  subscribeStatus: procedure.subscription(async function* ({ signal }) {
    const queue = createEventQueue<HostUpdateStatus>(signal);
    const onStatus = (status: HostUpdateStatus) => queue.push(status);

    eventEmitter.on(UPDATE_STATUS_CHANNEL, onStatus);
    // effect-lint-allow-try-catch: finally でイベントリスナーのクリーンアップが必要
    try {
      // 購読を始めてから問い合わせるので、その間の変化も取りこぼさない
      queue.push(await updaterService.getUpdateStatus());
      yield* queue.drain();
    } finally {
      eventEmitter.off(UPDATE_STATUS_CHANNEL, onStatus);
    }
  }),
});
