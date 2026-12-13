import { deliberationTag, judgeConvergence, usesDeliberation } from './review-policy.ts';
import type { DeliberationRef, Round } from './review-policy.ts';

/** PR の外部レビュー往復。ユーザー判断は回数と診断メモを一緒に持つ。 */
export type Consultation =
  | { kind: 'none' }
  | { kind: 'answered'; through: number; note: string; roundsAtConsultation: number };

export interface ExternalReviewHistory {
  pr: number;
  heads: string[];
  seenComments: string[];
  consultation: Consultation;
  roundsAtLastFeedback: number;
  reviewedCommentCount: number;
}

export const EXTERNAL_REVIEW_LIMIT = 3;

export const newExternalReviewHistory = (pr: number): ExternalReviewHistory => ({
  pr,
  heads: [],
  seenComments: [],
  consultation: { kind: 'none' },
  roundsAtLastFeedback: 0,
  reviewedCommentCount: 0,
});

export interface FeedbackObservation {
  head: string;
  commentIds: string[];
  roundsAtFeedback: number;
}

/** 新しいコメントだけを履歴へ反映する。再通知ではレビューの基準線を進めない。 */
export function observeFeedback(
  history: ExternalReviewHistory,
  observation: FeedbackObservation,
): ExternalReviewHistory {
  const unseen = [...new Set(observation.commentIds)].filter(
    (id) => !history.seenComments.includes(id),
  );
  if (unseen.length === 0) return history;
  const newHead = !history.heads.includes(observation.head);
  return {
    ...history,
    heads: newHead ? [...history.heads, observation.head] : history.heads,
    seenComments: [...history.seenComments, ...unseen],
    roundsAtLastFeedback: observation.roundsAtFeedback,
  };
}

/** 取得した指摘を同じレビュー時点でまとめて観測する。 */
export function observeFeedbackBatch(
  history: ExternalReviewHistory,
  observations: Omit<FeedbackObservation, 'roundsAtFeedback'>[],
  roundCount: number,
): ExternalReviewHistory {
  return observations.reduce(
    (current, observation) =>
      observeFeedback(current, { ...observation, roundsAtFeedback: roundCount }),
    history,
  );
}

export const needsUserDecision = (history: ExternalReviewHistory): boolean =>
  history.heads.length >= EXTERNAL_REVIEW_LIMIT &&
  (history.consultation.kind === 'none' || history.consultation.through < history.heads.length);

/** 最新の外部指摘に対するローカルレビューが収束したことを記録する。 */
export const markFeedbackReviewed = (history: ExternalReviewHistory): ExternalReviewHistory => ({
  ...history,
  reviewedCommentCount: history.seenComments.length,
});

/**
 * 外部レビューの往復が規定回数に達した後の方針を記録する。方針は rethink-before-asking の見直しの
 * 記録から決める（結論が ask ならユーザーに聞いた後、proceed なら推奨案へ方針を変えた後）。
 * メモの先頭に記録の指紋を残し、前回の相談と同じ記録の使い回しを reusesDeliberation で見分ける。
 */
export const acknowledgeFeedback = (
  history: ExternalReviewHistory,
  note: string,
  roundCount: number,
  deliberation: DeliberationRef,
): ExternalReviewHistory => ({
  ...history,
  consultation: {
    kind: 'answered',
    through: history.heads.length,
    // 相談の記録は最新の 1 件だけを持つので、前の相談で使った記録の指紋を引き継いで使い回しを見分ける。
    note: [...previousTags(history), deliberationTag(deliberation), note].join(' '),
    roundsAtConsultation: roundCount,
  },
});

const TAG = /\[見直し (?:ask|proceed) [0-9a-f]+\]/gu;
const previousTags = (history: ExternalReviewHistory): string[] =>
  history.consultation.kind === 'answered' ? (history.consultation.note.match(TAG) ?? []) : [];

export const reusesDeliberation = (
  history: ExternalReviewHistory,
  deliberation: DeliberationRef,
): boolean =>
  history.consultation.kind === 'answered' &&
  usesDeliberation(history.consultation.note, deliberation);

export type PushVerdict = 'allow' | 'consult_user' | 'review_locally';

/**
 * 外部指摘を受けた PR への push を通すかを決める。
 *
 * `rounds` はファイルにある並びをそのまま渡す（履歴が保存した基準線はこの並びの位置なので）。
 * `reviewable` はそのうちレビュー範囲に入るコミットの集合で、基準線より後のラウンドをこれで
 * 絞ってから収束を判定する。先に絞ると位置がずれるので、切り出してから絞る。null なら絞らない。
 */
export function judgeExternalPush(
  history: ExternalReviewHistory,
  rounds: Round[],
  currentSha: string,
  reviewedHeadPublished = false,
  reviewable: ReadonlySet<string> | null = null,
): PushVerdict {
  if (needsUserDecision(history)) return 'consult_user';
  // 成功した push の後は通常の追加コミットを再レビュー対象にしない。
  // push 失敗後に HEAD が変わった場合は、未公開の通過記録を流用しない。
  if (
    history.reviewedCommentCount >= history.seenComments.length &&
    (rounds.at(-1)?.sha === currentSha || reviewedHeadPublished)
  )
    return 'allow';
  const baseline = Math.max(
    history.roundsAtLastFeedback,
    history.consultation.kind === 'answered' ? history.consultation.roundsAtConsultation : 0,
  );
  const sinceFeedback = rounds.slice(baseline);
  const counted =
    reviewable === null
      ? sinceFeedback
      : sinceFeedback.filter((round) => reviewable.has(round.sha));
  if (judgeConvergence(counted, currentSha).kind !== 'converged') {
    return 'review_locally';
  }
  return 'allow';
}
