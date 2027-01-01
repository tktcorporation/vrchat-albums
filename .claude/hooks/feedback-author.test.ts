import { describe, expect, test } from 'bun:test';
import { mayActOn } from './feedback-author.ts';
import { parseGitHubFeedback } from './pr-feedback-github.ts';

const BOT = 'chatgpt-codex-connector';

describe('対応してよい相手の見分け', () => {
  test('リポジトリの関係者と、設定済みのレビュー bot だけを通す', () => {
    for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR'])
      expect(
        mayActOn({ author_association: association, user: { login: 'a', type: 'User' } }),
      ).toBe(true);
    expect(
      mayActOn({ author_association: 'NONE', user: { login: `${BOT}[bot]`, type: 'Bot' } }),
    ).toBe(true);
    expect(
      mayActOn({
        author_association: 'CONTRIBUTOR',
        user: { login: 'github-advanced-security[bot]', type: 'Bot' },
      }),
    ).toBe(true);
    // GraphQL は欄の名前が違い、bot の login に [bot] が付かない。
    expect(mayActOn({ authorAssociation: 'NONE', author: { __typename: 'Bot', login: BOT } })).toBe(
      true,
    );
    expect(
      mayActOn({ authorAssociation: 'OWNER', author: { __typename: 'User', login: 'a' } }),
    ).toBe(true);
  });

  test('部外者・bot と同じ名前の利用者・挙げていない bot・欄の無いものは通さない', () => {
    for (const row of [
      { author_association: 'NONE', user: { login: 'a', type: 'User' } },
      { author_association: 'CONTRIBUTOR', user: { login: 'a', type: 'User' } },
      { author_association: 'NONE', user: { login: BOT, type: 'User' } },
      { author_association: 'NONE', user: { login: `${BOT}-x[bot]`, type: 'Bot' } },
      { authorAssociation: 'NONE', author: { __typename: 'Bot', login: 'other' } },
      { user: { login: 'a' } },
      { author_association: 'NONE', user: null },
      undefined,
    ])
      expect(mayActOn(row)).toBe(false);
  });

  test('部外者の指摘は push の判定に数えず、本人に伝える分として返す', () => {
    const row = (id: number, association: string, login: string) => ({
      id,
      commit_id: 'head',
      created_at: '2026-01-01T00:00:00Z',
      submitted_at: '2026-01-01T00:00:00Z',
      state: 'CHANGES_REQUESTED',
      path: 'a.ts',
      author_association: association,
      user: { login, type: 'User' },
    });
    const outsiderReply = { ...row(3, 'NONE', 'stranger'), in_reply_to_id: 1 };
    const result = parseGitHubFeedback(
      { number: 1, headRefOid: 'head' },
      'me',
      [
        row(1, 'COLLABORATOR', 'mate'),
        row(2, 'NONE', 'stranger'),
        outsiderReply,
        // 関係者の返信は、部外者が始めたスレッドのものだけを新しい指摘として数える。
        { ...row(6, 'COLLABORATOR', 'mate'), in_reply_to_id: 1 },
        { ...row(7, 'COLLABORATOR', 'mate'), in_reply_to_id: 2 },
        row(4, 'OWNER', 'me'),
      ],
      [{ ...row(5, 'NONE', 'stranger'), submitted_at: '2025-12-31T00:00:00Z' }],
    );
    if (result.kind !== 'found') throw new Error(result.kind);
    expect(result.observations.flatMap(({ commentIds }) => commentIds)).toEqual([
      'comment:1',
      'comment:7',
    ]);
    // クラウドでは新しい方から数件だけを渡すので、種類によらず古い順に並べる。
    expect(result.outsiders).toEqual([
      { id: 'review:5', login: 'stranger', path: null },
      { id: 'comment:2', login: 'stranger', path: 'a.ts' },
      { id: 'comment:3', login: 'stranger', path: 'a.ts' },
    ]);
  });

  test('見分ける欄が欠けた応答では部外者と決めず、push の判定に数える', () => {
    const result = parseGitHubFeedback(
      { number: 1, headRefOid: 'head' },
      'me',
      [
        { id: 1, commit_id: 'head', created_at: '2026-01-01T00:00:00Z', user: { login: 'a' } },
        {
          id: 2,
          commit_id: 'head',
          created_at: '2026-01-01T00:00:01Z',
          author_association: 'NONE',
          user: { login: 'a' },
        },
      ],
      [],
    );
    if (result.kind !== 'found') throw new Error(result.kind);
    expect(result.observations).toHaveLength(2);
    expect(result.outsiders).toEqual([]);
  });
});
