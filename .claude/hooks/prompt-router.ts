#!/usr/bin/env bun
/**
 * UserPromptSubmit: ユーザーの依頼の型を見分け、その型で守るべき約束だけを文脈へ注入する。
 *
 * ルール文書は常時ロードされていても、依頼の場面で参照されないことがある。依頼文の言い回しから
 * 「委任」「説明要求」「レビューコメント対応」などの型を判定し、その場面に効く数行を依頼文の
 * 直後に添える。当たらなければ何も出さない（常時の文脈コストは増えない）。
 *
 * 型の一覧（正規表現と注入文）は 2 つの JSON が持つ。どちらも無ければ何もしない。
 *   - .claude/hooks/prompt-routes.json: 全リポジトリ共通の型（テンプレートから同期する）
 *   - .claude/hooks/project/prompt-routes.json: そのプロジェクトだけの型。先に試し、同じ id の共通の型を置き換える
 *
 * JSON の形:
 *   { "max": 3, "routes": [ { "id": "委任", "pattern": "いい感じに|お任せ", "flags": "u", "context": "..." } ] }
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

interface Route {
  id: string;
  pattern: string;
  flags?: string;
  context: string;
}
interface Config {
  max?: number;
  routes?: Route[];
}

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const configPaths = ['project/prompt-routes.json', 'prompt-routes.json']
  .map((path) => join(root, '.claude/hooks', path))
  .filter((path) => existsSync(path));
if (configPaths.length === 0) process.exit(0);

const input: { prompt?: string; user_prompt?: string } | null = await Bun.stdin
  .json()
  .catch(() => null);
const prompt = (input?.prompt ?? input?.user_prompt ?? '').trim();
// スラッシュコマンド、ツール出力の貼り付け、極端に短い入力は依頼文ではない
if (!prompt || prompt.startsWith('/') || prompt.startsWith('<') || prompt.length < 4)
  process.exit(0);

// 片方の JSON が壊れていても、もう片方の型は使う
const configs: Config[] = await Promise.all(
  configPaths.map((path) =>
    Bun.file(path)
      .json()
      .catch(() => ({})),
  ),
);
/** 形の違う項目と壊れた正規表現は、その型だけ無視する。 */
function compile(route: Partial<Route> | null): (Route & { regex: RegExp })[] {
  const { id, pattern, context, flags = 'u' } = route ?? {};
  if (typeof id !== 'string' || typeof pattern !== 'string' || typeof context !== 'string')
    return [];
  try {
    return [{ id, pattern, context, flags, regex: new RegExp(pattern, flags) }];
  } catch {
    return [];
  }
}
// 正規表現を確かめてから登録するので、プロジェクトの型が壊れていれば同じ id の共通の型が残る
const byId = new Map<string, Route & { regex: RegExp }>();
for (const config of configs) {
  const listed = config?.routes;
  for (const route of (Array.isArray(listed) ? listed : []).flatMap(compile))
    if (!byId.has(route.id)) byId.set(route.id, route);
}
const routes = [...byId.values()];
/** 1 回の依頼に注入する型の上限。多く当てても読まれないので絞る。 */
const limit = configs.find((config) => config?.max !== undefined)?.max ?? 3;

const matched = routes.filter((route) => route.regex.test(prompt)).slice(0, limit);
if (matched.length === 0) process.exit(0);

const context = matched.map((route) => `【依頼の型: ${route.id}】${route.context}`).join('\n');
console.log(
  JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context },
  }),
);
