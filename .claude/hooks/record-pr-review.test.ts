import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGitHubCheckout, neutralEnv } from './fake-github-checkout.ts';
import type { FakeGitHubCheckout } from './fake-github-checkout.ts';
import { readRounds } from './review-count.ts';
import { readReviewEvidence } from './review-evidence.ts';

const script = join(import.meta.dir, 'record-pr-review.ts');

let root = '';
/** git だけを置いた PATH。codex が無い環境でも収束することを、実行環境に左右されずに確かめる。 */
let path = '';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'record-pr-review-'));
  const gitPath = Bun.which('git');
  if (gitPath === null) throw new Error('git が PATH にありません');
  path = join(root, 'bin');
  await mkdir(path);
  await symlink(gitPath, join(path, 'git'));
});

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

function record(repo: FakeGitHubCheckout, ...args: string[]) {
  const result = Bun.spawnSync([process.execPath, script, ...args], {
    cwd: repo.cwd,
    env: { ...neutralEnv(), ...repo.env, PATH: path },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    code: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

const ledger = (repo: FakeGitHubCheckout): { rounds: string[] }[] => {
  const file = join(repo.cwd, '.git', 'claude', 'pr-review', 'attestations.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
};

describe('record-pr-review.ts', () => {
  test('codex の無い環境でも、2 ラウンド目が 0 件なら収束して証跡を書く', async () => {
    const repo = await fakeGitHubCheckout(root);
    expect(record(repo, '1').code).toBe(0);
    expect(ledger(repo)).toEqual([]);
    const result = record(repo, '0');
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('証跡を記録');
    expect(ledger(repo)).toEqual([expect.objectContaining({ rounds: ['1', '0'] })]);
  });

  test('1 ラウンド目が 0 件でも収束しない', async () => {
    const repo = await fakeGitHubCheckout(root);
    expect(record(repo, '0').stdout).toContain('あと 1 ラウンド');
    expect(ledger(repo)).toEqual([]);
  });

  test('知らないフラグを渡すと記録しない', async () => {
    const repo = await fakeGitHubCheckout(root);
    for (const flag of ['fallback', 'before-feedback', 'unknown'])
      expect(record(repo, '0', flag).code).toBe(1);
    expect(await readRounds({ cwd: repo.cwd })).toEqual([]);
  });

  test('クラウド用証跡に、codex review によるラウンドかを残す', async () => {
    const report = join(root, 'final-review.txt');
    await writeFile(report, 'no findings\n');
    const evidence = ['--base', 'origin/main', '--evidence', report];
    const reviewerOf = async (...flags: string[]) => {
      const repo = await fakeGitHubCheckout(root);
      expect(record(repo, '1').code).toBe(0);
      expect(record(repo, '0', ...flags, ...evidence).code).toBe(0);
      return (await readReviewEvidence({ cwd: repo.cwd }))?.reviewer;
    };
    expect(await reviewerOf()).toBe('self-declared review');
    expect(await reviewerOf('codex')).toBe('self-declared codex');
  });
});
