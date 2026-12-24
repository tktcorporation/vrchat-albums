import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BATCH_CONFIG } from '../../../../constants/batchConfig';
import { createPlayerBatcher } from '../useSessionPlayers';

vi.mock('@/trpc', () => ({ trpcClient: {} }));

const at = (minute: number) => new Date(2026, 11, 20, 21, minute);
const playersOf = (dates: Date[]) =>
  Object.fromEntries(
    dates.map((date) => [
      date.toISOString(),
      {
        players: [
          {
            id: date.toISOString(),
            playerId: null,
            playerName: `player-${date.getMinutes()}`,
            joinDateTime: date,
            createdAt: date,
            updatedAt: date,
          },
        ],
      },
    ]),
  );

describe('createPlayerBatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('応答を待つ間に来た問い合わせを、空で返さずに次の回で送る', async () => {
    const replies: (() => void)[] = [];
    const fetchPlayers = vi.fn(
      (dates: Date[]) =>
        new Promise<ReturnType<typeof playersOf>>((resolve) => {
          replies.push(() => resolve(playersOf(dates)));
        }),
    );
    const request = createPlayerBatcher(fetchPlayers);

    const first = request(at(1));
    await vi.advanceTimersByTimeAsync(BATCH_CONFIG.BATCH_DELAY_MS);
    const second = request(at(2));
    replies[0]();
    await expect(first).resolves.toMatchObject([{ playerName: 'player-1' }]);

    await vi.advanceTimersByTimeAsync(BATCH_CONFIG.BATCH_DELAY_MS);
    replies[1]();
    await expect(second).resolves.toMatchObject([{ playerName: 'player-2' }]);
    expect(fetchPlayers).toHaveBeenCalledTimes(2);
  });

  it('同じ訪問への問い合わせは 1 件にまとめ、失敗は全員に伝える', async () => {
    const fetchPlayers = vi.fn().mockRejectedValue(new Error('failed'));
    const request = createPlayerBatcher(fetchPlayers);
    const results = Promise.allSettled([request(at(1)), request(at(1))]);
    await vi.advanceTimersByTimeAsync(BATCH_CONFIG.BATCH_DELAY_MS);
    expect((await results).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(fetchPlayers).toHaveBeenCalledWith([at(1)]);
  });

  it('1 回に送る件数の上限を超えない', async () => {
    const fetchPlayers = vi.fn((dates: Date[]) =>
      Promise.resolve(playersOf(dates)),
    );
    const request = createPlayerBatcher(fetchPlayers);
    const dates = Array.from(
      { length: BATCH_CONFIG.MAX_SESSION_BATCH_SIZE + 5 },
      (_, index) => new Date(2026, 11, 20, 0, 0, index),
    );
    const all = Promise.all(dates.map((date) => request(date)));
    await vi.advanceTimersByTimeAsync(BATCH_CONFIG.BATCH_DELAY_MS * 3);
    await expect(all).resolves.toHaveLength(dates.length);
    expect(fetchPlayers.mock.calls.map(([batch]) => batch.length)).toEqual([
      BATCH_CONFIG.MAX_SESSION_BATCH_SIZE,
      5,
    ]);
  });
});
