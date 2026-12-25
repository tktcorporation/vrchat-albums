import { performance } from 'node:perf_hooks';

import { buildWorldSessions, resolveSession } from '@shared/worldSession';
import { asc, count, desc, like } from 'drizzle-orm';
import { Effect } from 'effect';

import { getDB } from '../../lib/db/client';
import { vrchatPlayerJoinLogs, vrchatWorldJoinLogs } from '../../lib/db/schema';
import { logger } from '../../lib/logger';
import * as worldJoinLogService from '../vrchatWorldJoinLog/service';
import { findVRChatWorldJoinLogFromPhotoList } from '../vrchatWorldJoinLogFromPhoto/service';

/**
 * 検索候補として利用可能なワールド名の一覧を取得する
 * @param query 検索クエリ（部分一致）
 * @param limit 最大件数
 * @returns 検索クエリに一致するワールド名の配列
 */
export const getWorldNameSuggestions = (
  query: string,
  limit: number,
): Effect.Effect<string[]> => {
  // データベースエラーは予期しないエラーなので、try-catchせずに上位に伝播
  return Effect.promise(async () => {
    const worldJoinLogs = getDB()
      .select({ worldName: vrchatWorldJoinLogs.worldName })
      .from(vrchatWorldJoinLogs)
      .where(like(vrchatWorldJoinLogs.worldName, `%${query}%`))
      .groupBy(vrchatWorldJoinLogs.worldName)
      .orderBy(asc(vrchatWorldJoinLogs.worldName))
      .limit(limit)
      .all();

    return worldJoinLogs.map((log) => log.worldName);
  });
};

/**
 * 検索候補として利用可能なプレイヤー名の一覧を取得する
 * @param query 検索クエリ（部分一致）
 * @param limit 最大件数
 * @returns 検索クエリに一致するプレイヤー名の配列
 */
export const getPlayerNameSuggestions = (
  query: string,
  limit: number,
): Effect.Effect<string[]> => {
  // データベースエラーは予期しないエラーなので、try-catchせずに上位に伝播
  return Effect.promise(async () => {
    const playerJoinLogs = getDB()
      .select({ playerName: vrchatPlayerJoinLogs.playerName })
      .from(vrchatPlayerJoinLogs)
      .where(like(vrchatPlayerJoinLogs.playerName, `%${query}%`))
      .groupBy(vrchatPlayerJoinLogs.playerName)
      .orderBy(asc(vrchatPlayerJoinLogs.playerName))
      .limit(limit)
      .all();

    return playerJoinLogs.map((log) => log.playerName);
  });
};

/**
 * よく遊ぶプレイヤー名のリストを取得する（頻度順）
 * @param limit 取得する最大件数
 * @returns よく遊ぶプレイヤー名の配列
 */
export const getFrequentPlayerNames = (
  limit: number,
): Effect.Effect<string[]> => {
  // データベースエラーは予期しないエラーなので、try-catchせずに上位に伝播
  return Effect.promise(async () => {
    const playerCounts = getDB()
      .select({ playerName: vrchatPlayerJoinLogs.playerName })
      .from(vrchatPlayerJoinLogs)
      .groupBy(vrchatPlayerJoinLogs.playerName)
      .orderBy(desc(count(vrchatPlayerJoinLogs.playerName)))
      .limit(limit)
      .all();

    return playerCounts.map((player) => player.playerName);
  });
};

/**
 * 通常のワールド参加ログと写真由来の参加ログを取得し、マージして並べる
 *
 * ワールドセッションの判定（`@shared/worldSession`）に渡す参加ログの取得元。
 * 写真のグループ化と同じく、通常ログと写真由来ログを `mergeVRChatWorldJoinLogs`
 * でマージした列を使うことで、プレイヤー一覧・検索とギャラリーの区切りを揃える。
 *
 * 予期しないエラーのみ発生するため、Effect の defect として伝播する。
 * E チャネルは never（型付きエラーなし）。
 *
 * @param searchParams - ログ検索パラメーター（gt / lt はどちらも境界を含まない）。
 *   limit は通常ログと写真由来ログのそれぞれに orderByJoinDateTime の順で適用するため、
 *   マージ後の件数は最大で limit の 2 倍になる
 * @param sortOrder - ソート順序（'desc' = 降順、'asc' = 昇順）
 * @returns ソート済みの統合ログ配列
 */
export const fetchAndMergeSortedWorldJoinLogs = (
  searchParams: {
    ltJoinDateTime?: Date;
    gtJoinDateTime?: Date;
    orderByJoinDateTime: 'asc' | 'desc';
    limit?: number;
  },
  sortOrder: 'desc' | 'asc' = 'desc',
): Effect.Effect<
  {
    id: string;
    worldId: string;
    worldName: string;
    worldInstanceId: string;
    joinDateTime: Date;
    createdAt: Date;
    updatedAt: Date | null;
  }[]
> =>
  Effect.promise(async () => {
    // 通常ログとPhotoAsLogを並行取得
    const [normalLogs, photoLogs] = await Promise.all([
      worldJoinLogService.findVRChatWorldJoinLogList(searchParams),
      findVRChatWorldJoinLogFromPhotoList(searchParams),
    ]);

    logger.debug({
      message: 'World join logs retrieved',
      normalLogsCount: normalLogs.length,
      photoLogsCount: photoLogs.length,
    });

    const mergedLogs = worldJoinLogService.mergeVRChatWorldJoinLogs({
      normalLogs: normalLogs,
      photoLogs: photoLogs,
    });

    return mergedLogs.toSorted((a, b) =>
      sortOrder === 'desc'
        ? b.joinDateTime.getTime() - a.joinDateTime.getTime()
        : a.joinDateTime.getTime() - b.joinDateTime.getTime(),
    );
  });

/**
 * プレイヤー名で検索して、そのプレイヤーがいたセッションの参加日時を返す
 *
 * 各プレイヤー参加日時を `@shared/worldSession` の判定でセッションへ対応付け、
 * セッションの開始日時を返す。参加ログは通常ログと写真由来ログのマージ済みの列を
 * 使うため、返す日時はギャラリーのグループの joinDateTime と一致する。
 *
 * メモリ使用量を抑えるため、プレイヤー検索結果に LIMIT を設定し、
 * セッション判定は二分探索でインメモリに行う。
 *
 * @param playerName 検索するプレイヤー名（部分一致）
 * @param options.limit 検索するプレイヤー参加ログの最大件数（デフォルト: 1000）
 * @param options.maxSessions 返すセッションの最大件数（デフォルト: 100）
 * @returns 該当するセッションの開始日時の配列（新しい順）
 */
export const searchSessionsByPlayerName = (
  playerName: string,
  options: { limit?: number; maxSessions?: number } = {},
): Effect.Effect<Date[]> =>
  Effect.gen(function* () {
    const startTime = performance.now();
    const { limit = 1000, maxSessions = 100 } = options;

    // データベースエラーは予期しないエラーなので defect として上位に伝播
    // プレイヤー名で部分一致検索（大文字小文字を区別しない）
    const playerJoinLogs = yield* Effect.sync(() =>
      getDB()
        .select({ joinDateTime: vrchatPlayerJoinLogs.joinDateTime })
        .from(vrchatPlayerJoinLogs)
        .where(like(vrchatPlayerJoinLogs.playerName, `%${playerName}%`))
        .orderBy(desc(vrchatPlayerJoinLogs.joinDateTime))
        .limit(limit)
        .all(),
    );

    if (playerJoinLogs.length === 0) {
      logger.debug(
        `searchSessionsByPlayerName: No players found for query "${playerName}"`,
      );
      return [];
    }

    // DESC 順なので先頭が最新、末尾が最古。判定に要る参加ログは、プレイヤー参加日時の
    // 範囲 [最古, 最新] にあるものと、最古より前で最も新しいもの（最古の参加日時が属する
    // セッションの開始）だけなので、履歴全体を読まずにこの 2 つだけを取得する。
    // gt / lt は境界を含まないため、1ms 広げて範囲の端ちょうどの参加ログを含める
    const playerJoinDates = playerJoinLogs.map((log) => log.joinDateTime);
    const maxPlayerJoinDate = playerJoinDates[0];
    const minPlayerJoinDate = playerJoinDates[playerJoinDates.length - 1];

    const [logsInRange, logsBeforeRange] = yield* Effect.all([
      fetchAndMergeSortedWorldJoinLogs(
        {
          gtJoinDateTime: new Date(minPlayerJoinDate.getTime() - 1),
          ltJoinDateTime: new Date(maxPlayerJoinDate.getTime() + 1),
          orderByJoinDateTime: 'asc',
        },
        'asc',
      ),
      fetchAndMergeSortedWorldJoinLogs(
        {
          ltJoinDateTime: minPlayerJoinDate,
          orderByJoinDateTime: 'desc',
          limit: 1,
        },
        'desc',
      ),
    ]);
    // 直前の参加ログは通常ログと写真由来ログから 1 件ずつ取るため最大 2 件になる。
    // 返すのはセッションの開始日時だけなので、最も新しい日時を持つものを残せば足りる
    const latestBeforeRange = logsBeforeRange[0]?.joinDateTime.getTime();
    const precedingJoins = logsBeforeRange.filter(
      (log) => log.joinDateTime.getTime() === latestBeforeRange,
    );
    const worldJoinLogs = [...precedingJoins, ...logsInRange];
    const sessions = buildWorldSessions(worldJoinLogs);

    const sessionJoinDates: Date[] = [];
    const processedSessionKeys = new Set<number>();

    for (const playerJoinDate of playerJoinDates) {
      if (sessionJoinDates.length >= maxSessions) {
        break;
      }
      const session = resolveSession(sessions, playerJoinDate);
      if (session === null) {
        continue;
      }
      const sessionStart = session.join.joinDateTime;
      // 同じワールドセッションを重複して追加しないようにする
      if (!processedSessionKeys.has(sessionStart.getTime())) {
        processedSessionKeys.add(sessionStart.getTime());
        sessionJoinDates.push(sessionStart);
      }
    }

    const endTime = performance.now();
    logger.debug(
      `searchSessionsByPlayerName: Found ${
        sessionJoinDates.length
      } unique sessions for player "${playerName}" in ${(
        endTime - startTime
      ).toFixed(
        2,
      )}ms (searched ${playerJoinLogs.length} player logs, ${worldJoinLogs.length} world logs)`,
    );

    // 新しい順にソートして返す
    return sessionJoinDates.toSorted((a, b) => b.getTime() - a.getTime());
  });
