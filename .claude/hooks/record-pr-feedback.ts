#!/usr/bin/env bun
/**
 * 3 回目以降の外部指摘について、採る方針を記録する。方針は rethink-before-asking の見直しの記録
 * （--deliberation）から決める。結論が ask ならユーザーの回答を得てから asked、proceed なら
 * 推奨案へ方針を変えて replan で記録する。
 */
import { deliberationErrorText, takeDeliberationArg } from './deliberation.ts';
import { hookCommand } from './hook-utils.ts';
import { refreshFeedback } from './pr-feedback-observation.ts';
import {
  EXTERNAL_REVIEW_LIMIT,
  acknowledgeFeedback,
  reusesDeliberation,
} from './pr-feedback-policy.ts';
import { ASKED, MIN_NOTE_LENGTH, normalizeNote } from './review-policy.ts';

const usage =
  `使い方: ${hookCommand('record-pr-feedback.ts')} <${ASKED}|replan> --deliberation <見直しの記録> ` +
  `"<レビューが続く原因と採る方針（${MIN_NOTE_LENGTH}文字以上）>"\n` +
  '見直しの記録は .claude/skills/rethink-before-asking/SKILL.md の手順で作る。' +
  `結論が ask ならユーザーの回答を得てから ${ASKED}、proceed なら replan で記録する。`;

const [decision, ...args] = process.argv.slice(2);
if (decision !== ASKED && decision !== 'replan') {
  console.error(usage);
  process.exit(1);
}
const taken = await takeDeliberationArg(args);
if (!taken.ok) {
  console.error(deliberationErrorText(taken.errors));
  process.exit(1);
}
const { deliberation } = taken;
const note = normalizeNote(taken.rest.join(' '));
if (deliberation === null || note.length < MIN_NOTE_LENGTH) {
  console.error(usage);
  process.exit(1);
}
if ((deliberation.outcome === 'ask' ? ASKED : 'replan') !== decision) {
  console.error(
    deliberation.outcome === 'ask'
      ? `見直しの記録の結論は ask（ユーザーに聞く）です。ユーザーの回答を得てから ${ASKED} で記録してください。`
      : '見直しの記録の結論は proceed（推奨案で進める）です。replan で記録し、ユーザーには進める方針を報告してください。',
  );
  process.exit(1);
}
// 実行したディレクトリのチェックアウトを対象にする（サブモジュールや worktree ならその中で実行する）。
const feedback = await refreshFeedback();
if (feedback.kind !== 'found') {
  console.error(
    feedback.kind === 'no_pr'
      ? '現在のブランチに開いている PR が見つかりません。'
      : feedback.reason,
  );
  process.exit(1);
}
const { history, rounds, path } = feedback;
if (history.heads.length < EXTERNAL_REVIEW_LIMIT) {
  console.error('外部レビューが相談を要する回数に達していません。');
  process.exit(1);
}
if (reusesDeliberation(history, deliberation)) {
  console.error(
    'この見直しの記録は前回の相談で使っています。今の指摘で見直し直し、新しい記録を渡してください。',
  );
  process.exit(1);
}
await Bun.write(
  path,
  JSON.stringify(acknowledgeFeedback(history, note, rounds.length, deliberation)),
);
console.log(
  `PR #${history.pr} の外部レビュー ${history.heads.length} 回について方針を記録しました（${decision}）。`,
);
