/**
 * PR のコメントを書いた人が、エージェントが自分で対応してよい相手かを見分ける。
 *
 * 公開リポジトリの PR には誰でもコメントを書けて、GitHub App は誰でも作れる。対応してよいのは、
 * リポジトリの所有者・組織のメンバー・招待された協力者と、下に挙げたレビュー bot だけにする。
 * 本文の名乗りや bot らしい名前では見分けない。
 */
import { isRecord } from './hook-utils.ts';

/**
 * 指摘に対応してよいレビュー bot の、GitHub App の名前（REST の `user.login` から `[bot]` を除いたもの）。
 * bot は `author_association` では部外者と区別できないので、名前で挙げる。別のレビュー bot を使うときは
 * ここへ足す。`github-advanced-security` は GitHub の code scanning で、検査の設定はリポジトリの関係者が決める。
 */
export const REVIEW_BOTS: readonly string[] = [
  'chatgpt-codex-connector',
  'github-advanced-security',
];

const INSIDERS: readonly unknown[] = ['OWNER', 'MEMBER', 'COLLABORATOR'];

/**
 * REST のコメント・レビュー（`user`・`author_association`）と GraphQL のコメント
 * （`author`・`authorAssociation`）のどちらも読む。見分けに要る欄が無いものは対応してよい相手とみなさない。
 */
export function mayActOn(row: unknown): boolean {
  if (!isRecord(row)) return false;
  if (INSIDERS.includes(row.author_association ?? row.authorAssociation)) return true;
  const author = isRecord(row.user) ? row.user : isRecord(row.author) ? row.author : null;
  if (author === null || typeof author.login !== 'string') return false;
  // 種類を先に見るので、bot と同じ名前の利用者は通らない。
  return (
    (author.type ?? author.__typename) === 'Bot' &&
    REVIEW_BOTS.includes(author.login.replace(/\[bot\]$/u, ''))
  );
}
