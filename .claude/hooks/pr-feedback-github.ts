import { mayActOn } from './feedback-author.ts';
import { createGitHubPort } from './github-port.ts';
import type { GitHubPort, GitHubUnavailableCause } from './github-port.ts';
import type { FeedbackObservation } from './pr-feedback-policy.ts';

/** 対応してよい相手でない人の指摘。レビューのやり直しや push の判定には数えず、本人に伝える。 */
export interface OutsiderFeedback {
  id: string;
  login: string;
  path: string | null;
}

const SHOWN_OUTSIDERS = 8;

/**
 * 部外者の指摘の場所と名前。文は指示として読まれないよう含めず、誰でも何件でも書けるので、
 * 同じ組をまとめて新しい方から決まった数だけを返す。
 */
export function outsiderPlaces(outsiders: Omit<OutsiderFeedback, 'id'>[]): string[] {
  const places = [
    ...new Set(outsiders.map(({ login, path }) => `${path ?? 'レビュー本文'} (${login})`)),
  ];
  const rest = places.length - SHOWN_OUTSIDERS;
  return [
    ...places.slice(-SHOWN_OUTSIDERS),
    ...(rest > 0 ? [`ほか ${rest} か所（gh api の応答で確かめる）`] : []),
  ];
}

/** GitHub の返答をドメインの外部指摘へ変換する境界。 */
export type GitHubFeedback =
  | { kind: 'no_pr' }
  | { kind: 'unavailable'; cause: GitHubUnavailableCause; reason: string }
  | {
      kind: 'found';
      pr: number;
      remoteHead: string;
      observations: Omit<FeedbackObservation, 'roundsAtFeedback'>[];
      outsiders: OutsiderFeedback[];
    };

interface ReviewComment {
  id: number;
  commit_id: string;
  created_at: string;
  pull_request_review_id?: number | null;
  in_reply_to_id?: number;
  path?: unknown;
  user: { login: string } | null;
}

interface ReviewSubmission {
  id: number;
  commit_id: string;
  submitted_at: string | null;
  state: string;
  user: { login: string } | null;
}

function isReviewComment(value: unknown): value is ReviewComment {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'id' in value &&
    typeof value.id === 'number' &&
    Number.isInteger(value.id) &&
    'commit_id' in value &&
    typeof value.commit_id === 'string' &&
    value.commit_id !== '' &&
    'created_at' in value &&
    typeof value.created_at === 'string' &&
    'user' in value &&
    (value.user === null ||
      (typeof value.user === 'object' &&
        value.user !== null &&
        'login' in value.user &&
        typeof value.user.login === 'string'))
  );
}

function isReviewSubmission(value: unknown): value is ReviewSubmission {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number' &&
    Number.isInteger(value.id) &&
    'commit_id' in value &&
    typeof value.commit_id === 'string' &&
    value.commit_id !== '' &&
    'submitted_at' in value &&
    (value.submitted_at === null || typeof value.submitted_at === 'string') &&
    'user' in value &&
    (value.user === null ||
      (typeof value.user === 'object' &&
        value.user !== null &&
        'login' in value.user &&
        typeof value.user.login === 'string')) &&
    'state' in value &&
    typeof value.state === 'string'
  );
}

/** CLI と cloud connector の raw REST payload に同じ検証・抽出を適用する。 */
export function parseGitHubFeedback(
  view: unknown,
  viewerLogin: unknown,
  comments: unknown,
  reviews: unknown,
): GitHubFeedback {
  if (typeof view !== 'object' || view === null) {
    return { kind: 'unavailable', cause: 'unknown', reason: 'PR の JSON を解析できませんでした' };
  }
  const number = 'number' in view ? view.number : undefined;
  const remoteHead = 'headRefOid' in view ? view.headRefOid : undefined;
  if (typeof number !== 'number' || !Number.isInteger(number) || !number) {
    return { kind: 'unavailable', cause: 'unknown', reason: 'PR 番号を読み取れませんでした' };
  }
  if (typeof viewerLogin !== 'string' || !viewerLogin.trim()) {
    return {
      kind: 'unavailable',
      cause: 'unknown',
      reason: 'GitHub のログイン名を取得できませんでした',
    };
  }
  if (!Array.isArray(comments) || !comments.every(isReviewComment)) {
    return {
      kind: 'unavailable',
      cause: 'unknown',
      reason: 'レビューコメントの項目が不足しています',
    };
  }
  if (!Array.isArray(reviews) || !reviews.every(isReviewSubmission)) {
    return { kind: 'unavailable', cause: 'unknown', reason: 'レビューの項目が不足しています' };
  }
  const login = viewerLogin.trim().toLowerCase();
  const reviewedHeads = new Map(reviews.map((review) => [review.id, review.commit_id]));
  const byOthers = (row: { user: { login: string } | null }): boolean =>
    row.user?.login.toLowerCase() !== login;
  // 誰でも書けるコメントを数えると、部外者が push を止めたりレビューを繰り返させたりできる。
  // 見分ける欄が欠けた応答では部外者と決められないので、数えて push を止める側に倒す。
  const byOutsider = (row: { user: object | null }): boolean =>
    'author_association' in row && (row.user === null || 'type' in row.user) && !mayActOn(row);
  const outsiders = [
    ...comments
      .filter((comment) => byOthers(comment) && byOutsider(comment))
      .map((comment) => ({
        row: comment,
        id: `comment:${comment.id}`,
        path: comment.path,
        at: comment.created_at,
      })),
    ...reviews
      .filter(
        (review) => byOthers(review) && byOutsider(review) && review.state === 'CHANGES_REQUESTED',
      )
      .map((review) => ({
        row: review,
        id: `review:${review.id}`,
        path: null,
        at: review.submitted_at ?? '',
      })),
  ]
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .map(({ row, id, path }) => ({
      id,
      login: row.user?.login ?? '?',
      path: typeof path === 'string' ? path : null,
    }));
  // 返信は、元の指摘を数えているので数えない。部外者が始めたスレッドは元を数えないので、返信を数える。
  const outsiderIds = new Set(outsiders.map(({ id }) => id));
  const startsFinding = ({ in_reply_to_id: root }: ReviewComment): boolean =>
    root === undefined || outsiderIds.has(`comment:${root}`);
  const observations = [
    ...comments
      .filter((comment) => byOthers(comment) && !byOutsider(comment) && startsFinding(comment))
      .map((comment) => ({
        at: comment.created_at,
        id: comment.id,
        head: reviewedHeads.get(comment.pull_request_review_id ?? -1) ?? comment.commit_id,
        commentIds: [`comment:${comment.id}`],
      })),
    ...reviews
      .filter(
        (review) =>
          review.submitted_at !== null &&
          byOthers(review) &&
          !byOutsider(review) &&
          review.state === 'CHANGES_REQUESTED',
      )
      .map((review) => ({
        at: review.submitted_at!,
        id: review.id,
        head: review.commit_id,
        commentIds: [`review:${review.id}`],
      })),
  ]
    .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)
    .map(({ head, commentIds }) => ({ head, commentIds }));
  return {
    kind: 'found',
    pr: number,
    remoteHead: typeof remoteHead === 'string' ? remoteHead : '',
    observations,
    outsiders,
  };
}

/**
 * 現在のブランチの PR に付いた外部指摘を GitHub から取る。GitHub への問い合わせは Port
 * （github-port.ts）を通すので、GraphQL を拒否する実行環境でも REST だけで判定できる。
 * `port` を渡すと、同じ hook 実行の中で取得済みの PR・ログイン名を使い回す。
 */
export async function fetchGitHubFeedback(
  tree: string,
  port: GitHubPort = createGitHubPort(tree),
): Promise<GitHubFeedback> {
  const lookup = await port.findOpenPullRequest();
  if (lookup.kind === 'no_pr') return lookup;
  if (lookup.kind === 'unavailable') return lookup;
  const { number, headSha } = lookup.pullRequest;
  const login = await port.viewerLogin();
  if (login.kind === 'unavailable') return login;
  const comments = await port.reviewComments(number);
  if (comments.kind === 'unavailable') return comments;
  const reviews = await port.reviews(number);
  if (reviews.kind === 'unavailable') return reviews;
  return parseGitHubFeedback(
    { number, headRefOid: headSha },
    login.value,
    comments.value,
    reviews.value,
  );
}
