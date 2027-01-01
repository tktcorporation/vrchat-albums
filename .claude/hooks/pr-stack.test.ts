import { describe, expect, test } from 'bun:test';
import { joinStack } from './pr-stack.ts';
import type { StackApi } from './pr-stack.ts';

/** base は土台のブランチ。省けば main。 */
interface FakeStack {
  number: number;
  open: boolean;
  prs: number[];
  base?: string;
}

/** open な PR（head → 番号と base）と stack だけを持つ、メモリ上の GitHub。 */
function fakeGitHub(
  pulls: Record<string, { number: number; base: string }>,
  stacks: FakeStack[] = [],
) {
  const writes: { path: string; body: unknown }[] = [];
  const row = (stack: FakeStack) => ({
    number: stack.number,
    base: { ref: stack.base ?? 'main' },
    open: stack.open,
    pull_requests: stack.prs.map((number) => ({ number })),
  });
  const api: StackApi = async (path, body) => {
    if (body !== undefined) {
      writes.push({ path, body });
      const { pull_requests: prs } = body as { pull_requests: number[] };
      const target = stacks.find((stack) => path === `stacks/${stack.number}/add`);
      if (target) target.prs.push(...prs);
      else stacks.push({ number: 90, open: true, prs: [...prs] });
      return { kind: 'ok', value: row(target ?? stacks[stacks.length - 1]) };
    }
    const url = new URL(path, 'https://example.com/');
    if (url.pathname === '/stacks') {
      const pr = Number(url.searchParams.get('pull_request'));
      return { kind: 'ok', value: stacks.filter((stack) => stack.prs.includes(pr)).map(row) };
    }
    const branch = (url.searchParams.get('head') ?? '').replace(/^owner:/u, '');
    const pull = pulls[branch];
    return { kind: 'ok', value: pull ? [{ number: pull.number, base: { ref: pull.base } }] : [] };
  };
  return { api, writes };
}

const join = (api: StackApi, number: number, baseRef: string) =>
  joinStack(api, { number, baseRef }, 'owner', 'main');

describe('joinStack', () => {
  test('下の PR が stack に入っていなければ、default branch まで辿った並びで stack を作る', async () => {
    const { api, writes } = fakeGitHub({
      a: { number: 1, base: 'main' },
      b: { number: 2, base: 'a' },
    });
    expect(await join(api, 3, 'b')).toEqual({ kind: 'stacked', pullRequests: [1, 2, 3] });
    expect(writes).toEqual([{ path: 'stacks', body: { pull_requests: [1, 2, 3] } }]);
  });

  test('下の PR が stack に入っていれば、その上に足す', async () => {
    const { api, writes } = fakeGitHub(
      { a: { number: 1, base: 'main' }, b: { number: 2, base: 'a' } },
      [{ number: 90, open: true, prs: [1, 2] }],
    );
    expect(await join(api, 3, 'b')).toEqual({ kind: 'stacked', pullRequests: [1, 2, 3] });
    expect(writes).toEqual([{ path: 'stacks/90/add', body: { pull_requests: [3] } }]);
  });

  test('途中の PR だけが stack に入っていなければ、抜けている分も合わせて足す', async () => {
    const { api, writes } = fakeGitHub(
      { a: { number: 1, base: 'main' }, b: { number: 2, base: 'a' }, c: { number: 3, base: 'b' } },
      [{ number: 90, open: true, prs: [1, 2] }],
    );
    expect(await join(api, 4, 'c')).toEqual({ kind: 'stacked', pullRequests: [1, 2, 3, 4] });
    expect(writes).toEqual([{ path: 'stacks/90/add', body: { pull_requests: [3, 4] } }]);
  });

  test('既に stack に入っている PR には何も書き込まない', async () => {
    const { api, writes } = fakeGitHub({ a: { number: 1, base: 'main' } }, [
      { number: 90, open: true, prs: [1, 2] },
    ]);
    expect(await join(api, 2, 'a')).toEqual({ kind: 'stacked', pullRequests: [1, 2] });
    expect(writes).toEqual([]);
  });

  test('閉じた stack には足さず、新しい stack を作る', async () => {
    const { api, writes } = fakeGitHub({ a: { number: 1, base: 'main' } }, [
      { number: 80, open: false, prs: [1] },
    ]);
    expect(await join(api, 2, 'a')).toEqual({ kind: 'stacked', pullRequests: [1, 2] });
    expect(writes).toEqual([{ path: 'stacks', body: { pull_requests: [1, 2] } }]);
  });

  test('base が default branch か、base のブランチに PR が無ければ、stack を作らない', async () => {
    const { api, writes } = fakeGitHub({});
    expect(await join(api, 1, 'main')).toEqual({ kind: 'not_stacked' });
    expect(await join(api, 1, 'a')).toEqual({ kind: 'not_stacked' });
    expect(writes).toEqual([]);
  });

  test('下の PR の base を default branch まで辿れなければ、stack を作らずに理由を返す', async () => {
    const broken = fakeGitHub({ b: { number: 2, base: 'merged' } });
    expect(await join(broken.api, 3, 'b')).toMatchObject({
      kind: 'failed',
      reason: expect.stringContaining('#2 の base のブランチ merged に open な PR が無く'),
    });
    const loop = fakeGitHub({ a: { number: 1, base: 'b' }, b: { number: 2, base: 'a' } });
    expect(await join(loop.api, 2, 'a')).toMatchObject({ kind: 'failed' });
    expect([...broken.writes, ...loop.writes]).toEqual([]);
  });

  test('今ある stack の土台が default branch でなければ、足さずに理由を返す', async () => {
    const pulls = { a: { number: 1, base: 'release' }, b: { number: 2, base: 'a' } };
    const { api, writes } = fakeGitHub(pulls, [
      { number: 90, open: true, prs: [1, 2], base: 'release' },
    ]);
    const expected = { kind: 'failed', reason: expect.stringContaining('土台が release') };
    expect(await join(api, 3, 'b')).toMatchObject(expected);
    expect(await join(api, 2, 'a')).toMatchObject(expected);
    expect(writes).toEqual([]);
  });

  test('GitHub が拒否したら理由を返す', async () => {
    const { api } = fakeGitHub({ a: { number: 1, base: 'main' } });
    const refusing: StackApi = async (path, body) =>
      body === undefined ? api(path) : { kind: 'failed', reason: 'HTTP 422' };
    expect(await join(refusing, 2, 'a')).toEqual({ kind: 'failed', reason: 'HTTP 422' });
  });
});
