import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dir, 'prompt-router.ts');
let root = '';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'prompt-router-'));
});
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

/** 共通・プロジェクトの JSON を置いた作業ディレクトリで hook を動かし、注入された文脈を返す。 */
async function route(prompt: string, files: { common?: string; project?: string }) {
  const cwd = await mkdtemp(join(root, 'repo-'));
  await mkdir(join(cwd, '.claude/hooks/project'), { recursive: true });
  if (files.common !== undefined)
    await Bun.write(join(cwd, '.claude/hooks/prompt-routes.json'), files.common);
  if (files.project !== undefined)
    await Bun.write(join(cwd, '.claude/hooks/project/prompt-routes.json'), files.project);
  const result = Bun.spawnSync([process.execPath, script], {
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    stdin: Buffer.from(JSON.stringify({ prompt })),
  });
  expect(result.exitCode).toBe(0);
  const output = result.stdout.toString();
  return output === '' ? '' : JSON.parse(output).hookSpecificOutput.additionalContext;
}
const routes = (...list: [string, string, string][]) =>
  JSON.stringify({ routes: list.map(([id, pattern, context]) => ({ id, pattern, context })) });

describe('共通の型とプロジェクトの型', () => {
  const common = routes(['a', 'つくって', '共通 a'], ['b', 'つくって', '共通 b']);

  test('どちらも無ければ何も出さない', async () => {
    expect(await route('これをつくって', {})).toBe('');
  });
  test('プロジェクトの JSON が無くても共通の型を使う', async () => {
    expect(await route('これをつくって', { common })).toBe(
      '【依頼の型: a】共通 a\n【依頼の型: b】共通 b',
    );
  });
  test('プロジェクトの型を先に出し、同じ id の共通の型を置き換える', async () => {
    const project = routes(['b', 'つくって', '固有 b']);
    expect(await route('これをつくって', { common, project })).toBe(
      '【依頼の型: b】固有 b\n【依頼の型: a】共通 a',
    );
  });
  test('プロジェクトの JSON が壊れていても共通の型を使う', async () => {
    expect(await route('これをつくって', { common, project: '{' })).toContain('共通 a');
  });
  test.each([
    '{"routes":[null]}',
    '{"routes":{}}',
    '{"routes":[{"id":"a","pattern":"(","context":"固有 a"}]}',
  ])('プロジェクトの型の形が違えば、その型だけ無視する: %s', async (project) => {
    expect(await route('これをつくって', { common, project })).toBe(
      '【依頼の型: a】共通 a\n【依頼の型: b】共通 b',
    );
  });
});

describe('配る prompt-routes.json', () => {
  const ids = async (prompt: string) => {
    const common = await Bun.file(join(import.meta.dir, 'prompt-routes.json')).text();
    const context: string = await route(prompt, { common });
    return [...context.matchAll(/【依頼の型: (.+?)】/gu)].map((match) => match[1]);
  };

  test.each([
    ['通知の仕組みをいい感じに作って', ['着手前の確認']],
    ['この変更で PR を作って', ['PR 作成']],
    ['Cloudflare のキューを追加したい', ['インフラ・設定の変更']],
    ['二度と起きないようにルール化して', ['再発防止']],
    ['あの件どうなった？', ['状態確認']],
    ['引き継ぎの文面を作って', ['着手前の確認', '状態確認']],
    ['この関数の意味を教えて', []],
    ['テストがどうなったか見て、落ちてたら直して', []],
    ['今の状態は壊れてるので直して', []],
    ['引き継ぎ資料を読んで続きを進めて', []],
    ['どうなったら完了と言えるか決めて', []],
    ['マージしておいて', []],
    ['README の誤字を直しておいて', []],
    ['その方針で進めて', []],
    ['ドメインモデルに状態を追加して', []],
    ['トークン数の表示を変更して', []],
    ['既存のルールにしたがって書き直して', []],
    ['二度と聞かないで', []],
    ['引き継ぎ書に書いてある作業を進めて', []],
    ['いつものブランチで修正してほしい', []],
    ['毎回エラーになるので直してほしい', []],
    ['ルール化されているか確認して', []],
    ['作ってもらった PR をマージして', []],
    ['前に作ってくれた画面のバグを直して', []],
    ['毎回テストを実行するようにして', ['再発防止']],
  ])('%s', async (prompt, expected) => {
    expect(await ids(prompt)).toEqual(expected);
  });
});
