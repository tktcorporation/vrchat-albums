/**
 * 積み重ねた PR を GitHub の stack（stacked pull requests）に登録する手順。
 *
 * PR の base を別の PR のブランチにしただけでは、GitHub は PR を 1 本ずつしかマージできない。stack に
 * 登録すると、いちばん上の PR をマージしたときに下の PR もまとめて入る。
 *
 * API: https://docs.github.com/en/rest/pulls/stacks
 */
import { isRecord } from './hook-utils.ts';

/** REST の 1 回の呼び出し。path は `repos/<owner>/<repo>/` より後ろ。失敗は理由の文で返す。 */
export type StackApi = (
  path: string,
  body?: unknown,
) => Promise<{ kind: 'ok'; value: unknown } | { kind: 'failed'; reason: string }>;

export type StackResult =
  /** stack に入っている。pullRequests は下から上の順。 */
  | { kind: 'stacked'; pullRequests: number[] }
  /** base のブランチに open な PR が無いので、積み重ねた PR ではない。 */
  | { kind: 'not_stacked' }
  | { kind: 'failed'; reason: string };

interface OpenStack {
  number: number;
  /** stack の土台のブランチ。いちばん上の PR をマージすると、ここへ全部入る。 */
  baseRef: string;
  pullRequests: number[];
}

const numberOf = (value: unknown): number | null =>
  isRecord(value) && typeof value.number === 'number' ? value.number : null;

function openStack(value: unknown): OpenStack | null {
  if (!isRecord(value) || value.open !== true || !Array.isArray(value.pull_requests)) return null;
  const number = numberOf(value);
  const baseRef = isRecord(value.base) ? value.base.ref : undefined;
  return number === null || typeof baseRef !== 'string'
    ? null
    : {
        number,
        baseRef,
        pullRequests: value.pull_requests.map(numberOf).filter((pr): pr is number => pr !== null),
      };
}

/**
 * PR を、base のブランチの PR と同じ stack に入れる。下の PR がまだ stack に入っていなければ、
 * default branch に着くまで base を辿り、並び全体で新しい stack を作る。既に入っていれば何もしない。
 * 途中で辿れないときと、今ある stack の土台が default branch でないときは、書き込まずに理由を返す。
 * いちばん上の PR をマージしても default branch に入らないため。
 */
export async function joinStack(
  api: StackApi,
  pr: { number: number; baseRef: string },
  owner: string,
  defaultBranch: string,
): Promise<StackResult> {
  const stackOf = async (number: number): Promise<OpenStack | string | null> => {
    const found = await api(`stacks?pull_request=${number}`);
    if (found.kind === 'failed') return found.reason;
    const stack = Array.isArray(found.value)
      ? (found.value.map(openStack).find((entry) => entry !== null) ?? null)
      : null;
    return stack === null || stack.baseRef === defaultBranch
      ? stack
      : `#${number} の stack の土台が ${stack.baseRef} なので、いちばん上の PR をマージしても ${defaultBranch} には入りません。stack を解除し、いちばん下の PR の base を ${defaultBranch} に直してから登録し直してください。`;
  };
  const submit = async (path: string, numbers: number[]): Promise<StackResult> => {
    const saved = await api(path, { pull_requests: numbers });
    if (saved.kind === 'failed') return saved;
    const stack = openStack(saved.value);
    return stack === null
      ? { kind: 'failed', reason: '応答から stack を読み取れません' }
      : { kind: 'stacked', pullRequests: stack.pullRequests };
  };

  const current = await stackOf(pr.number);
  if (typeof current === 'string') return { kind: 'failed', reason: current };
  if (current !== null) return { kind: 'stacked', pullRequests: current.pullRequests };

  // 下から上の順。base を 1 つ辿るたびに先頭へ足す。
  const chain = [pr.number];
  let baseRef = pr.baseRef;
  while (baseRef !== defaultBranch) {
    const head = encodeURIComponent(`${owner}:${baseRef}`);
    const pulls = await api(`pulls?head=${head}&state=open`);
    if (pulls.kind === 'failed') return pulls;
    const lower: unknown = Array.isArray(pulls.value) ? pulls.value[0] : undefined;
    const number = numberOf(lower);
    if (number === null) {
      if (chain.length === 1) return { kind: 'not_stacked' };
      return {
        kind: 'failed',
        reason: `#${chain[0]} の base のブランチ ${baseRef} に open な PR が無く、${defaultBranch} まで辿れません。#${chain[0]} の base を直してから登録してください。`,
      };
    }
    if (chain.includes(number))
      return { kind: 'failed', reason: `#${number} の base を辿ると #${number} 自身に戻ります。` };
    const stack = await stackOf(number);
    if (typeof stack === 'string') return { kind: 'failed', reason: stack };
    if (stack !== null) return submit(`stacks/${stack.number}/add`, chain);
    chain.unshift(number);
    const base = isRecord(lower) && isRecord(lower.base) ? lower.base.ref : undefined;
    if (typeof base !== 'string')
      return { kind: 'failed', reason: `#${number} の base を応答から読み取れません` };
    baseRef = base;
  }
  return chain.length === 1 ? { kind: 'not_stacked' } : submit('stacks', chain);
}
