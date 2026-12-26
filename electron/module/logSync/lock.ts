import { Cause, Effect, Exit, Semaphore } from 'effect';

/**
 * ログ同期の並行実行を直列化するセマフォ (permit=1)。
 *
 * 定期的なバックグラウンド同期（backgroundTimer.ts）と、ユーザー操作による FULL/INCREMENTAL 同期が
 * 同時に走ると、ログの保存 → 登録の順序前提が崩れ、DB 二重書き込みやキャッシュ不整合を
 * 招く (ADR-001)。モジュールスコープで単一インスタンスを保持し、全ての syncLogs 呼び出しを直列化する。
 * 進捗ストリームの実行（initProgress/emitter.ts）も permit を持っている間に開始・終了するので、
 * 実行が重なることは無い。
 *
 * 生の boolean フラグ（共有可変状態）ではなく Semaphore を使う理由:
 * withPermits は Effect の完了時（成功・失敗・中断のいずれでも）permit を必ず解放するため、
 * フラグの戻し忘れやエラー経路での取りこぼしによるデッドロックが構造的に起きない。
 */
const syncMutex = Effect.runSync(Semaphore.make(1));

/**
 * syncMutex の permit を持っていることを示す値。`withLogSyncLock` と `runWithLogSyncLock` だけが作れるので、
 * これを要求する関数は permit を持たない呼び出し元から呼べない。
 *
 * logStore のファイルや、ログから作った DB の行を書き換える関数は、必ずこれを受け取る。書き換えが重なると、
 * 互いの行を壊したり、取り込みを元に戻すときに消す行を取り違えたりするため。受け取った値は、task が終わった後に使わない。
 *
 * 写真の索引と、写真のファイル名から作った行は含まない。取り込みも、それを元に戻す処理も、触らないため。
 *
 * 例外は 2 つある。調査用の SQL コンソール（`debug/debugController.ts`）は、打った SQL をそのまま流すので、排他を取らない。
 * 起動時の DB の移行（`lib/db/client.ts` の `migrateRDBClient`）は、排他を取った初期化の中で呼ぶが、この値は受け取らない。
 *
 * permit は再入できないため、permit を持ったまま `syncLogs` を呼ぶと待ち続けてしまう。
 * その場合は `syncLogsHoldingLock` を使う。
 */
class LogSyncLockToken {
  /** private メンバーを持たせて構造的に同じ形の値と区別する（実行時には存在しない） */
  declare private readonly brand: never;
}
export type LogSyncLock = LogSyncLockToken;

/**
 * syncMutex の permit を持っている間だけ task を実行する。
 * logStore のファイルや、ログから作った DB の行を書き換える処理を、ログ同期と重ならないようにするために使う。
 */
export const withLogSyncLock = <A, E>(
  task: (lock: LogSyncLock) => Effect.Effect<A, E>,
): Effect.Effect<A, E> =>
  syncMutex.withPermits(1)(Effect.suspend(() => task(new LogSyncLockToken())));

/**
 * `withLogSyncLock` の Promise 版。
 * 起動時の初期化が、進捗ストリームの実行の開始から終了までを単独の同期と重ならないようにするために使う。
 * task の reject はそのまま呼び出し元へ伝える。
 */
export const runWithLogSyncLock = async <T>(
  task: (lock: LogSyncLock) => Promise<T>,
): Promise<T> => {
  const exit = await Effect.runPromiseExit(
    withLogSyncLock((lock) => Effect.promise(() => task(lock))),
  );
  return Exit.match(exit, {
    onSuccess: (value) => value,
    onFailure: (cause) => {
      throw Cause.squash(cause);
    },
  });
};
