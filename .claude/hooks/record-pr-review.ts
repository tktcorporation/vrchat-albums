#!/usr/bin/env bun
import { $ } from 'bun';
import { readFile } from 'node:fs/promises';
import { hookCommand, originRepository, workingTree } from './hook-utils.ts';
import { formatIsoUtc, nowMs } from './iso-time.ts';
import {
  appendAttestation,
  branchName,
  readAttestations,
  roundSummary,
} from './pr-review-gate.ts';
import { createReviewEvidence, parseRoundArgs, writeReviewEvidence } from './review-evidence.ts';
import { appendEntry, readEntries, readRecordedEntries, reviewTargetSha } from './review-count.ts';
import { deliberationErrorText, takeDeliberationArg } from './deliberation.ts';
import {
  ASKED,
  CHECKPOINT_DECISIONS,
  CHECKPOINT_INTERVAL,
  LONG_REVIEW_ROUNDS,
  MIN_NOTE_LENGTH,
  assertNever,
  convergenceReason,
  isCheckpointDecision,
  isRoundFlag,
  roundFlagError,
  reviewerLabel,
  judgeCheckpoint,
  judgeRound,
  roundFromFlags,
  formatEntries,
  roundsOf,
} from './review-policy.ts';
import type {
  CheckpointReason,
  CheckpointRejection,
  DueState,
  Entry,
} from './review-policy.ts';

// 対象は実行したディレクトリのチェックアウト。サブモジュールや worktree で作業しているときは、
// そのディレクトリからこのスクリプトを（絶対パスで）実行する。
const command = hookCommand('record-pr-review.ts');
const usage =
  '使い方:\n' +
  `  ラウンドの記録: ${command} <このラウンドの指摘件数> [codex|fallback] [accepted]\n` +
  `  振り返りの記録: ${command} checkpoint <${CHECKPOINT_DECISIONS.join('|')}> [--deliberation <見直しの記録>] "<診断メモ>"\n` +
  `  ${ASKED} と、停滞・長期化での replan には --deliberation が要る（.claude/skills/rethink-before-asking/SKILL.md）。\n` +
  'クラウド用証跡: ラウンド引数に --base <git-ref> --evidence <report-path> を追加。レポート全文と HEAD/base/記録のハッシュを保存（自己申告）。\n' +
  '指摘に対応し終えたラウンドだけを記録する。指摘 0 件のラウンドは 0 を渡す。\n' +
  'codex review でレビューしたラウンドは codex を渡す。codex が使えない環境で、codex の代わりに\n' +
  '別のレビュアーが最後のラウンドを行ったときは fallback を渡す（`codex login status` が成功する\n' +
  '環境では拒否する。その確認が時間内に終わらない・起動できないときも記録しない）。\n' +
  'どちらも自己申告であり、hook は実行の有無を検証しない。虚偽の記録は\n' +
  '.claude/rules/agent-work-discipline.md のツール結果の捏造にあたる。\n' +
  'ユーザーが残る指摘を受け入れて途中収束させる場合は accepted も渡す（このときは\n' +
  '実際の指摘件数をそのまま記録し、0 だと偽らない）。\n' +
  '対象はレビューを終えて修正をコミットした後の HEAD。未コミットの変更が残る状態で記録しない。\n' +
  `${CHECKPOINT_INTERVAL} ラウンドごとに振り返りが必要になり、済ませるまで、収束しないラウンドを記録できない。\n` +
  `停滞したとき、またはラウンドが ${LONG_REVIEW_ROUNDS} に達したときは、方針を変えずに続ける continue は使えない。\n` +
  `見直し（rethink-before-asking）を済ませ、その結論に従ってユーザーに聞く（${ASKED}）か、推奨案へ方針を変えて報告する（replan）。`;

const noteGuide =
  `診断メモ（${MIN_NOTE_LENGTH} 文字以上）には、指摘をどう分類したか、レビューが続く原因は何か、` +
  '設計・要件・進め方を変える必要があるかを書いてください。件数が減っていても、中身の確認は省略できません。';
const consultationGuide =
  '方針を決める前に、.claude/skills/rethink-before-asking/SKILL.md の手順で見直してください。' +
  'pr-review-loop の「振り返り」にある 5 つの問いに全ラウンドの指摘から根拠付きで答え、Web で前例を出典付きで調べ、' +
  '問題を構造で消す案を含む 2〜3 案を比べ、案を見せない独立の見直しを済ませて、記録ファイルに書きます。' +
  '記録の結論が ask ならユーザーに聞いてから asked、proceed なら推奨案で進めて replan で記録し、ユーザーには報告だけ送ります。';
const trendText = (counts: number[]): string => counts.join(' → ');

function checkpointReasonText(reason: CheckpointReason, counts: number[]): string {
  switch (reason.kind) {
    case 'stalled':
      return `指摘件数が停滞している（${trendText(counts)}）`;
    case 'long':
      return `レビューが ${reason.totalRounds} ラウンドに及んでいる`;
    default:
      return assertNever(reason);
  }
}

function rejectionText(rejection: CheckpointRejection): string {
  switch (rejection.kind) {
    case 'not_due':
      return `振り返りの時期ではありません（直近の振り返り以降 ${rejection.counts.length} ラウンド。${CHECKPOINT_INTERVAL} ラウンドで必要になります）。`;
    case 'must_rethink':
      return `${checkpointReasonText(rejection.reason, rejection.counts)}ので、方針を変えずに続ける continue は使えません。${consultationGuide}`;
    case 'needs_deliberation':
      return `${rejection.decision} の記録には、見直しの記録（--deliberation <ファイル>）が要ります。${consultationGuide}`;
    case 'outcome_mismatch':
      return rejection.outcome === 'ask'
        ? `見直しの記録の結論は ask（ユーザーに聞く）です。ユーザーの回答を得てから ${ASKED} で記録してください。`
        : `見直しの記録の結論は proceed（推奨案で進める）です。replan で記録し、ユーザーには進める方針を報告してください。`;
    case 'reused_deliberation':
      return 'この見直しの記録は前の振り返りで使っています。今の状況で見直し直し、新しい記録を渡してください。';
    case 'note_too_short':
      return `診断メモが短すぎます。${noteGuide}`;
    default:
      return assertNever(rejection);
  }
}

function blockedText(state: DueState, rerun: string): string {
  let decide: string;
  if (state.reason === null) {
    decide =
      '2. 方針を変えるか、変えずに続けるかを決めて、\n' +
      `   ${command} checkpoint <${CHECKPOINT_DECISIONS.filter((decision) => decision !== ASKED).join('|')}> "<診断メモ>"\n`;
  } else {
    decide =
      `2. ${checkpointReasonText(state.reason, state.counts)}ので、${consultationGuide}\n` +
      `   ${command} checkpoint <${ASKED}|replan> --deliberation <見直しの記録> "<診断メモ>"\n`;
  }
  return (
    `振り返りが必要です（指摘件数の推移: ${trendText(state.counts)}）。このラウンドの記録は保留しました。\n` +
    '次の順に進めてください。\n' +
    '1. .claude/skills/pr-review-loop/SKILL.md の「振り返り」で、指摘の中身を分類し、共通の構造的原因と、より良い解決策がないかを確認する\n' +
    `${decide}   を実行する。${noteGuide}\n` +
    `3. 保留したラウンドを、もう一度 ${rerun} で記録する`
  );
}

const [countArg, ...rawArgs] = process.argv.slice(2);

if (countArg === 'checkpoint') {
  const [decision, ...rest] = rawArgs;
  if (!isCheckpointDecision(decision)) {
    console.error(usage);
    process.exit(1);
  }
  const taken = await takeDeliberationArg(rest);
  if (!taken.ok) {
    console.error(deliberationErrorText(taken.errors));
    process.exit(1);
  }
  const verdict = judgeCheckpoint(
    await readEntries(),
    decision,
    taken.rest.join(' '),
    await reviewTargetSha(),
    taken.deliberation,
    await readRecordedEntries(),
  );
  if (verdict.kind === 'reject') {
    console.error(rejectionText(verdict.rejection));
    process.exit(1);
  }
  await appendEntry(verdict.entry);
  console.log(`振り返りを記録（${decision}）。次のラウンドから記録できます。`);
  process.exit(0);
}

let parsedArgs: ReturnType<typeof parseRoundArgs>;
try {
  parsedArgs = parseRoundArgs(rawArgs);
} catch (error) {
  console.error(String(error));
  process.exit(1);
}
const { flags: flagArgs, baseRef, evidencePath } = parsedArgs;

if (countArg === undefined || !/^\d+$/.test(countArg) || !flagArgs.every(isRoundFlag)) {
  console.error(usage);
  process.exit(1);
}
/**
 * codex review をこの環境で実行できるか。PATH にあるだけでは足りない: ツールのインストールで
 * 入っていても、ログインしていない、あるいは Codex 自身のネットワークを切ったサンドボックスの
 * 中では、レビューを実行できない。`codex login status` が時間内に終わらない・起動できないときは
 * unknown を返す（使えないと決めつけて fallback を通さない）。
 *
 * 判定は保存済みのログインを見る `codex login status` の終了コードだけに拠る。環境変数の API キー
 * だけで codex を動かしている環境は、使えない側に判定されうる。
 */
function codexAvailability(): 'available' | 'unavailable' | 'unknown' {
  if (process.env.CODEX_SANDBOX_NETWORK_DISABLED === '1') return 'unavailable';
  const codex = Bun.which('codex');
  if (codex === null) return 'unavailable';
  let status: ReturnType<typeof Bun.spawnSync>;
  try {
    status = Bun.spawnSync([codex, 'login', 'status'], {
      stdout: 'ignore',
      stderr: 'ignore',
      timeout: 10_000,
    });
  } catch {
    // 起動自体の失敗（実行権限が無い、shim の先のインタプリタが無い等）は spawnSync が投げる
    return 'unknown';
  }
  if (status.exitCode === null) return 'unknown';
  return status.exitCode === 0 ? 'available' : 'unavailable';
}

// fallback は codex が使えない環境に限る。判定は fallback のときだけ行う（codex を起動するため）。
const availability = flagArgs.includes('fallback') ? codexAvailability() : 'unavailable';
if (availability === 'unknown') {
  console.error(
    '`codex login status` が終わらないか起動できず、codex を使えるか判定できませんでした。codex の状態を確かめてから、もう一度記録してください。',
  );
  process.exit(1);
}
const flagError = roundFlagError(flagArgs, availability === 'available');
if (flagError !== null) {
  console.error(flagError);
  process.exit(1);
}
// 追跡ファイルの変更だけを見る。レビュー対象は `git diff origin/<default-branch>...HEAD` で、
// 未追跡ファイルはそこに含まれないため、無関係な作業ファイルの存在では止めない。
const status = await $`git status --porcelain --untracked-files=no`.quiet().nothrow();
if (status.exitCode === 0 && status.text().trim()) {
  console.error(
    '追跡ファイルに未コミットの変更があります。レビュー対象は「レビューを終えて修正をコミットした後の HEAD」なので、先にコミットしてから記録してください。',
  );
  process.exit(1);
}
const round = roundFromFlags(Number(countArg), await reviewTargetSha(), flagArgs);
const verdict = judgeRound(await readEntries(), round);
if (verdict.kind === 'blocked') {
  const rerun = `${command} ${[countArg, ...flagArgs].join(' ')}`;
  console.error(blockedText(verdict.state, rerun));
  process.exit(1);
}
const entry: Entry = { kind: 'round', round };
// Validate the complete report and resolve its base before changing the rounds SSOT.
let evidence;
if (baseRef !== undefined && evidencePath !== undefined) {
  const base = await $`git rev-parse --verify ${`${baseRef}^{commit}`}`.quiet().nothrow();
  if (base.exitCode !== 0) {
    console.error('Cannot resolve review base commit.');
    process.exit(1);
  }
  try {
    evidence = createReviewEvidence({
      headSha: await reviewTargetSha(),
      baseRef,
      baseSha: base.text().trim(),
      reviewer: reviewerLabel(round.reviewer),
      reportText: await readFile(evidencePath, 'utf8'),
      // The rounds file keeps every record, including ones outside the review range; hash
      // the whole file as it will read after this append, as check-cloud-pr.ts does.
      roundsText: formatEntries([...(await readRecordedEntries()), entry]),
    });
  } catch (error) {
    console.error(String(error));
    process.exit(1);
  }
}
const rounds = roundsOf(verdict.entries);
const converged = verdict.convergence.kind === 'converged';
// 指摘があって収束しなかったラウンド（accepted で収束したものを除く）は、HEAD の証跡と、このブランチ（detached HEAD ならこのチェックアウト）で
// 記録した証跡のうち HEAD の祖先にあるものを取り消す。
// ラウンドは指摘を直してコミットした後に記録するので、指摘の見つかったコミットは HEAD ではなく
// その祖先にあることが多い。取り消しは SHA ごとなので、同じコミットを指す他のブランチの証跡も
// 無効になる。他のブランチだけで記録した証跡（積み重ねたブランチの土台や、default branch に
// 取り込まれたコミット）は、このブランチの指摘の対象とは限らないので取り消さない。
// 取り消したコミットは、そのコミットで収束を記録し直すまでゲートを通らない。
// 祖先かどうかを確かめられない（オブジェクトが無い等）ときは、取り消して警告する。
// ラウンドの記録より先に書くので、台帳への書き込みが失敗すればラウンドも記録されず、再実行で取り消し直せる。
// 指摘 0 件のラウンドは、収束の条件（最後が codex か fallback）を満たさなくても指摘を示さないので取り消さない。
const tree = await workingTree();
const [origin, branch] = await Promise.all([originRepository(tree), branchName(tree)]);
const repo = origin ? `${origin.owner}/${origin.repo}`.toLowerCase() : null;
if (!converged && round.count > 0 && origin !== null && repo !== null) {
  const candidates = (await readAttestations()).filter(
    (entry) =>
      entry.repo === repo &&
      entry.host === origin.host &&
      // detached HEAD ではブランチで絞れないので、このチェックアウトで記録した証跡を候補にする。
      (entry.sha === round.sha ||
        (branch === null ? entry.checkout === tree : entry.branch === branch)),
  );
  const revoked = new Set<string>();
  for (const entry of candidates) {
    if (revoked.has(entry.sha)) continue;
    if (entry.sha !== round.sha) {
      const ancestor = await $`git -C ${tree} merge-base --is-ancestor ${entry.sha} ${round.sha}`
        .quiet()
        .nothrow();
      if (ancestor.exitCode === 1) continue;
      if (ancestor.exitCode !== 0)
        console.error(
          `${entry.sha} が HEAD の祖先か確かめられないため、念のため証跡を取り消します（git merge-base の終了コード ${ancestor.exitCode}）。`,
        );
    }
    revoked.add(entry.sha);
    await appendAttestation({
      sha: entry.sha,
      repo,
      host: origin.host,
      branch: branch ?? entry.branch,
      checkout: tree,
      rounds: rounds.map(roundSummary),
      accepted: false,
      at: formatIsoUtc(nowMs()),
      revoked: true,
    });
  }
  if (revoked.size > 0)
    console.log(
      `PR 作成ゲートの証跡を取り消しました（${[...revoked].join(', ')}）。指摘を直したコミットで収束を記録し直すまで、これらのコミットのまま PR は作れません。`,
    );
}
await appendEntry(entry);
// A failed sidecar write leaves the cloud gate closed: old evidence no longer matches rounds.
if (evidence) await writeReviewEvidence(evidence);
const state =
  verdict.convergence.kind === 'converged'
    ? 'PR 作成前レビューは収束。既存 PR の外部指摘後は、指摘の観測以降に 2 ラウンドのレビューが必要'
    : `未収束（${convergenceReason(verdict.convergence)}）`;
const flagText = flagArgs.map((flag) => `、${flag}`).join('');
console.log(`ラウンド ${rounds.length} を記録（指摘 ${countArg} 件${flagText}）。${state}。`);
// 収束した HEAD の SHA を PR 作成ゲートの証跡として台帳に残す（pr-review-gate.ts）。
if (converged) {
  if (origin === null || repo === null || branch === null) {
    console.log(
      `${repo === null ? 'origin から owner/repo を読み取れない' : 'detached HEAD である'}ため、PR 作成ゲートの証跡は書けませんでした。origin を設定し、ブランチをチェックアウトしてから記録し直してください。`,
    );
  } else {
    await appendAttestation({
      sha: round.sha,
      repo,
      host: origin.host,
      branch,
      checkout: tree,
      rounds: rounds.map(roundSummary),
      accepted: round.accepted,
      at: formatIsoUtc(nowMs()),
    });
    console.log(
      `PR 作成ゲートの証跡を記録（${repo}@${branch} ${round.sha}）。この SHA を push すれば PR を作成できます。`,
    );
  }
}
if (verdict.next.status === 'due' && !converged) {
  const { counts, reason } = verdict.next;
  console.log(
    `次のラウンドに進む前に振り返りが必要です（指摘件数の推移: ${trendText(counts)}）。件数が減っていても、指摘の中身を分類して構造的原因を確認します。` +
      (reason === null ? '' : `${checkpointReasonText(reason, counts)}ので、${consultationGuide}`) +
      '手順は .claude/skills/pr-review-loop/SKILL.md の「振り返り」にあります。',
  );
}
