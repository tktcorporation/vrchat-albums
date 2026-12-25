import { performance } from 'node:perf_hooks';

import { Effect } from 'effect';

import { logger } from '../../lib/logger';

/** ログ同期の 1 段階を、始まりと、終わるまでにかかった時間を記録しながら行う */
export const logStep = <A, E>(
  name: string,
  step: Effect.Effect<A, E>,
): Effect.Effect<A, E> =>
  Effect.gen(function* () {
    logger.info(`start ${name}`);
    const startedAt = performance.now();
    const result = yield* step;
    logger.info(
      `done ${name}: ${(performance.now() - startedAt).toFixed(0)} ms`,
    );
    return result;
  });
