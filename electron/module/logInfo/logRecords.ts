import { and, asc, between, eq, gte, lte } from 'drizzle-orm';
import type { Effect } from 'effect';
import { match } from 'ts-pattern';
import { z } from 'zod';

import { type DBExecutor, getDB } from '../../lib/db/client';
import {
  vrchatPlayerJoinLogs,
  vrchatPlayerLeaveLogs,
  vrchatWorldJoinLogs,
} from '../../lib/db/schema';
import { type DBQueueError, getDBQueue } from '../../lib/dbQueue';
import type { LogSyncLock } from '../logSync/lock';
import type {
  VRChatPlayerJoinLog,
  VRChatPlayerLeaveLog,
  VRChatWorldJoinLog,
} from '../vrchatLog/service';
import { insertVRChatPlayerJoinLogs } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import { insertVRChatPlayerLeaveLogs } from '../VRChatPlayerLeaveLogModel/playerLeaveLog.model';
import { insertVRChatWorldJoinLogs } from '../vrchatWorldJoinLog/VRChatWorldJoinLogModel/s_model';

/** ログ行から読み取った出来事。DB の 1 行になる */
export type LogInfo =
  | VRChatWorldJoinLog
  | VRChatPlayerJoinLog
  | VRChatPlayerLeaveLog;

/** 出来事を種類ごとのテーブルに登録し、新しく登録した行を返す。登録済みの出来事は飛ばす */
export const insertLogInfos = (
  lock: LogSyncLock,
  executor: DBExecutor,
  logInfos: readonly LogInfo[],
) => ({
  worldJoins: insertVRChatWorldJoinLogs(
    lock,
    executor,
    logInfos.filter((log) => log.logType === 'worldJoin'),
  ),
  playerJoins: insertVRChatPlayerJoinLogs(
    lock,
    executor,
    logInfos.filter((log) => log.logType === 'playerJoin'),
  ),
  playerLeaves: insertVRChatPlayerLeaveLogs(
    lock,
    executor,
    logInfos
      .filter((log) => log.logType === 'playerLeave')
      .map((log) => ({
        leaveDateTime: log.leaveDate,
        playerName: log.playerName,
        playerId: log.playerId,
      })),
  ),
});

const LOG_TYPES = ['worldJoin', 'playerJoin', 'playerLeave'] as const;

/** 出来事を DB の中で 1 つに決める値。テーブルの一意インデックスと同じ組み合わせ */
export const LogRecordKeySchema = z.object({
  type: z.enum(LOG_TYPES),
  /** ワールド参加ではインスタンス ID、プレイヤーの参加・退出ではプレイヤー名 */
  name: z.string(),
  at: z.coerce.date(),
});
export type LogRecordKey = z.infer<typeof LogRecordKeySchema>;

export const toLogRecordKey = (logInfo: LogInfo): LogRecordKey =>
  match(logInfo)
    .with({ logType: 'worldJoin' }, (log) => ({
      type: log.logType,
      name: log.worldInstanceId.value,
      at: log.joinDate,
    }))
    .with({ logType: 'playerJoin' }, (log) => ({
      type: log.logType,
      name: log.playerName,
      at: log.joinDate,
    }))
    .with({ logType: 'playerLeave' }, (log) => ({
      type: log.logType,
      name: log.playerName,
      at: log.leaveDate,
    }))
    .exhaustive();

const LOG_TABLES = {
  worldJoin: {
    table: vrchatWorldJoinLogs,
    name: vrchatWorldJoinLogs.worldInstanceId,
    at: vrchatWorldJoinLogs.joinDateTime,
  },
  playerJoin: {
    table: vrchatPlayerJoinLogs,
    name: vrchatPlayerJoinLogs.playerName,
    at: vrchatPlayerJoinLogs.joinDateTime,
  },
  playerLeave: {
    table: vrchatPlayerLeaveLogs,
    name: vrchatPlayerLeaveLogs.playerName,
    at: vrchatPlayerLeaveLogs.leaveDateTime,
  },
} as const;

const identify = (name: string, at: Date) => `${at.getTime()} ${name}`;

/** 期間の両端を含む。省いた側には限りが無い */
export interface LogPeriod {
  from?: Date;
  to?: Date;
}

/** DB に登録した出来事を、種類ごとに古い順で返す */
export const listLogRecords = ({ from, to }: LogPeriod) => {
  const db = getDB();
  const within = (type: (typeof LOG_TYPES)[number]) => {
    const { at } = LOG_TABLES[type];
    return and(from && gte(at, from), to && lte(at, to));
  };
  return {
    worldJoins: db
      .select()
      .from(vrchatWorldJoinLogs)
      .where(within('worldJoin'))
      .orderBy(asc(vrchatWorldJoinLogs.joinDateTime))
      .all(),
    playerJoins: db
      .select()
      .from(vrchatPlayerJoinLogs)
      .where(within('playerJoin'))
      .orderBy(asc(vrchatPlayerJoinLogs.joinDateTime))
      .all(),
    playerLeaves: db
      .select()
      .from(vrchatPlayerLeaveLogs)
      .where(within('playerLeave'))
      .orderBy(asc(vrchatPlayerLeaveLogs.leaveDateTime))
      .all(),
  };
};
export type LogRecords = ReturnType<typeof listLogRecords>;

/** まだ DB に無い出来事だけを返す */
export const findUnregistered = (
  keys: readonly LogRecordKey[],
): LogRecordKey[] =>
  LOG_TYPES.flatMap((type) => {
    const keysOfType = keys.filter((key) => key.type === type);
    if (keysOfType.length === 0) {
      return [];
    }
    const { table, name, at } = LOG_TABLES[type];
    const range = keysOfType.reduce(
      ({ from, to }, key) => ({
        from: key.at < from ? key.at : from,
        to: key.at > to ? key.at : to,
      }),
      { from: keysOfType[0].at, to: keysOfType[0].at },
    );
    const registered = new Set(
      getDB()
        .select({ name, at })
        .from(table)
        .where(between(at, range.from, range.to))
        .all()
        .map((row) => identify(row.name, row.at)),
    );
    return keysOfType.filter(
      (key) => !registered.has(identify(key.name, key.at)),
    );
  });

/**
 * `keys` の出来事を DB から消し、`remaining` を登録する。取り込みを元に戻すときに使う。
 *
 * `remaining` は、`keys` のうち、取り除いた行のほかにも書いてあった出来事。消さずに残すと、
 * 取り除いた行から登録したワールド名やユーザー ID のままになるので、消してから、残った行の内容で登録し直す。
 */
export const replaceLogRecords = (
  lock: LogSyncLock,
  keys: readonly LogRecordKey[],
  remaining: readonly LogInfo[],
): Effect.Effect<void, DBQueueError> =>
  getDBQueue().transaction((tx) => {
    for (const key of keys) {
      const { table, name, at } = LOG_TABLES[key.type];
      tx.delete(table)
        .where(and(eq(name, key.name), eq(at, key.at)))
        .run();
    }
    insertLogInfos(lock, tx, remaining);
  }, 'logRecords.replace');
