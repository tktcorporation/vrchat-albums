import { useEffect, useState } from 'react';

import { trpcClient } from '@/trpc';

import { BATCH_CONFIG } from '../../../constants/batchConfig';
import { logger } from '../../../lib/logger';

/** その訪問の間にいた人 */
interface PlayerInfo {
  id: string;
  playerId: string | null;
  playerName: string;
  joinDateTime: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface PendingSession {
  joinDateTime: Date;
  waiters: {
    resolve: (players: PlayerInfo[]) => void;
    reject: (error: unknown) => void;
  }[];
}

type FetchPlayers = (
  joinDateTimes: Date[],
) => Promise<Record<string, { players: PlayerInfo[] } | undefined>>;

/**
 * 訪問ごとの問い合わせを、短い間だけためて 1 回にまとめる。
 * 送る分は先に待ち行列から取り出し、応答を待つ間に来た問い合わせと混ぜない。
 */
export const createPlayerBatcher = (fetchPlayers: FetchPlayers) => {
  const pending = new Map<number, PendingSession>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isRunning = false;

  const schedule = () => {
    if (timer === null && !isRunning && pending.size > 0) {
      timer = setTimeout(() => void run(), BATCH_CONFIG.BATCH_DELAY_MS);
    }
  };

  const run = async () => {
    timer = null;
    isRunning = true;
    const batch = [...pending.values()].slice(
      0,
      BATCH_CONFIG.MAX_SESSION_BATCH_SIZE,
    );
    for (const { joinDateTime } of batch) {
      pending.delete(joinDateTime.getTime());
    }
    // effect-lint-allow-try-catch: React フロントエンド境界
    try {
      const result = await fetchPlayers(
        batch.map(({ joinDateTime }) => joinDateTime),
      );
      for (const { joinDateTime, waiters } of batch) {
        const players = result[joinDateTime.toISOString()]?.players ?? [];
        for (const { resolve } of waiters) {
          resolve(players);
        }
      }
    } catch (error) {
      for (const { reject } of batch.flatMap(({ waiters }) => waiters)) {
        reject(error);
      }
    } finally {
      isRunning = false;
      schedule();
    }
  };

  return (joinDateTime: Date): Promise<PlayerInfo[]> =>
    new Promise((resolve, reject) => {
      // 開始日時がミリ秒まで一致する訪問だけを同じとみなす。近いだけの別の訪問には、別の人がいる。
      const key = joinDateTime.getTime();
      const session = pending.get(key) ?? { joinDateTime, waiters: [] };
      session.waiters.push({ resolve, reject });
      pending.set(key, session);
      schedule();
    });
};

const requestPlayers = createPlayerBatcher((joinDateTimes) =>
  trpcClient.logInfo.getSessionInfoBatch.query(joinDateTimes),
);

/** その訪問の間にいた人。まだ分からない間は null、取れなかったときは空。 */
export const useSessionPlayers = (
  joinDateTime: Date,
  enabled: boolean,
): PlayerInfo[] | null => {
  const time = joinDateTime.getTime();
  const [loaded, setLoaded] = useState<{
    time: number;
    players: PlayerInfo[];
  } | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let isCurrent = true;
    requestPlayers(joinDateTime)
      .then((players) => {
        if (isCurrent) {
          setLoaded({ time: joinDateTime.getTime(), players });
        }
      })
      .catch((error: unknown) => {
        logger.warn({ message: 'Failed to load players of a visit', error });
        if (isCurrent) {
          setLoaded({ time: joinDateTime.getTime(), players: [] });
        }
      });
    return () => {
      isCurrent = false;
    };
    // 一覧を取り直すと同じ時刻でも別の Date になる。いる間に人が増えるため、そのたびに聞き直す。
  }, [joinDateTime, enabled]);

  return loaded?.time === time ? loaded.players : null;
};
