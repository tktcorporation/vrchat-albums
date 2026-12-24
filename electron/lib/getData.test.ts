import { Effect, Exit } from 'effect';
import { afterEach, expect, it, vi } from 'vitest';

import { FetchError, getData } from './getData';

afterEach(() => {
  vi.unstubAllGlobals();
});

const failureOf = async (respond: () => Promise<Response>) => {
  vi.stubGlobal('fetch', vi.fn(respond));
  const exit = await Effect.runPromiseExit(
    Effect.flip(getData('https://example.com/worlds/1')),
  );
  if (Exit.isFailure(exit)) {
    throw new Error('想定内の失敗として返らなかった');
  }
  return exit.value;
};

it('オフラインで応答が無いときも、想定内の失敗として返す', async () => {
  const error = await failureOf(() =>
    Promise.reject(new TypeError('fetch failed')),
  );
  expect(error).toBeInstanceOf(FetchError);
  expect(error.status).toBe(0);
});

it('応答がエラーのときは、その状態コードを返す', async () => {
  const error = await failureOf(() =>
    Promise.resolve(new Response('{}', { status: 404 })),
  );
  expect(error.status).toBe(404);
});
