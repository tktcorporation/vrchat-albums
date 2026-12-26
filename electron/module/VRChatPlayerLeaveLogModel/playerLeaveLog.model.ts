import { insertInChunks } from '../../lib/db/chunkedInsert';
import type { DBExecutor } from '../../lib/db/client';
import { vrchatPlayerLeaveLogs } from '../../lib/db/schema';
import type { LogSyncLock } from '../logSync/lock';

/**
 * プレイヤー退出ログの行。
 *
 * @see docs/log-sync-architecture.md - ログ同期の設計
 * @see docs/photo-grouping-logic.md - セッション単位の写真グループ化
 */
export type VRChatPlayerLeaveLogModel =
  typeof vrchatPlayerLeaveLogs.$inferSelect;

/**
 * プレイヤー退出ログを一括登録し、新しく登録した行を返す。
 *
 * 同期で実行するので、ログの一括登録のトランザクション（`logSync/registerLogs.ts`）の中から
 * そのトランザクションを渡して呼べる。同じ人の同じ日時の退出が既にあれば、挿入しない。
 */
export const insertVRChatPlayerLeaveLogs = (
  _lock: LogSyncLock,
  executor: DBExecutor,
  leaveLogList: {
    leaveDateTime: Date;
    playerName: string;
    playerId: string | null;
  }[],
): VRChatPlayerLeaveLogModel[] => {
  return insertInChunks(
    executor,
    vrchatPlayerLeaveLogs,
    leaveLogList,
    (tx, rows) =>
      tx
        .insert(vrchatPlayerLeaveLogs)
        .values(rows)
        .onConflictDoNothing()
        .returning()
        .all(),
  );
};
