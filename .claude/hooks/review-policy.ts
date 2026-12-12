/**
 * レビューループの記録形式と、収束・振り返りの判定。副作用を持たない純粋なルールだけを置く。
 * ファイルの読み書きは review-count.ts、コマンドの入出力は record-pr-review.ts が担う。
 */

/**
 * ラウンドのレビュアー。codex は `codex review`、fallback は codex が使えない環境で codex の
 * 代わりに最後のラウンドを担った別のレビュアー（code-reviewer 系のサブエージェント等）、other は
 * それ以外の通常のラウンド。fallback を codex と記録させないために分けて持つ。
 */
export type Reviewer = 'codex' | 'fallback' | 'other';

export interface Round {
  /** レビュアーが挙げた指摘件数。accepted なラウンドでも実際の件数を残す（虚偽記録にしない）。 */
  count: number;
  /** このラウンドがレビューした HEAD の SHA。収束後に別のコミットが乗ったら無効にする。 */
  sha: string;
  reviewer: Reviewer;
  /**
   * 途中収束（直しても指摘の根本原因が変わらない）で、ユーザーが残る指摘を受け入れた
   * ラウンド。件数が 0 でなくても収束の対象になる。
   */
  accepted: boolean;
}

/** ラウンドの記録に付けられるフラグ。記録形式と CLI の引数は、どちらもこの配列から導く。 */
export const ROUND_FLAGS = ['codex', 'fallback', 'accepted'] as const;
export type RoundFlag = (typeof ROUND_FLAGS)[number];
export const isRoundFlag = (value: string): value is RoundFlag =>
  ROUND_FLAGS.some((flag) => flag === value);
export const roundFromFlags = (count: number, sha: string, flags: readonly RoundFlag[]): Round => ({
  count,
  sha,
  reviewer: flags.includes('codex') ? 'codex' : flags.includes('fallback') ? 'fallback' : 'other',
  accepted: flags.includes('accepted'),
});
/** 各フラグが立つ条件。フラグを足すと、ここに対応を書かない限り型エラーになる。 */
const FLAG_IS_SET: Record<RoundFlag, (round: Round) => boolean> = {
  codex: (round) => round.reviewer === 'codex',
  fallback: (round) => round.reviewer === 'fallback',
  accepted: (round) => round.accepted,
};
const flagsOf = (round: Round): RoundFlag[] =>
  ROUND_FLAGS.filter((flag) => FLAG_IS_SET[flag](round));

/** クラウド用の証拠（review-evidence.ts）に残すレビュアー名。どれも自己申告で、認証ではない。 */
const REVIEWER_LABELS: Record<Reviewer, string> = {
  codex: 'self-declared codex',
  fallback: 'self-declared fallback reviewer (codex unavailable)',
  other: 'self-declared review',
};
export const reviewerLabel = (reviewer: Reviewer): string => REVIEWER_LABELS[reviewer];

/**
 * ラウンドの記録に渡されたフラグの矛盾。codex と fallback は同時に立たない。fallback は codex が
 * 使えない環境に限る: codex が使えるのに別のレビュアーで最後のラウンドを閉じさせない。
 * codex が使えるかは記録する側（record-pr-review.ts）が調べて渡す。
 *
 * 逆向き（codex が使えないと判定した環境での codex の記録）は拒否しない。codex は PATH の外
 * （npx 等）からも実行でき、記録する側の判定は「fallback に逃げられるか」を決めるためのものだから。
 */
export function roundFlagError(
  flags: readonly RoundFlag[],
  codexAvailable: boolean,
): string | null {
  if (flags.includes('codex') && flags.includes('fallback')) {
    return 'codex と fallback は同時に渡せません。実際にレビューしたほうだけを渡してください。';
  }
  if (flags.includes('fallback') && codexAvailable) {
    return 'この環境では codex が使えます。最後のラウンドは codex review で行い、codex を渡して記録してください。';
  }
  return null;
}

/**
 * 振り返りの決定。continue は方針を変えずに続ける、replan は方針を変える、asked は
 * ユーザーに確認して指示を得た。いずれも記録するエージェント自身の申告で、hook は検証しない。
 */
export const CHECKPOINT_DECISIONS = ['continue', 'replan', 'asked'] as const;
export type CheckpointDecision = (typeof CHECKPOINT_DECISIONS)[number];
export const isCheckpointDecision = (value: string): value is CheckpointDecision =>
  CHECKPOINT_DECISIONS.some((decision) => decision === value);
/** ユーザーに確認して方針を決めた、という決定。見直しの記録の結論が ask のときに使う。 */
export const ASKED = 'asked' satisfies CheckpointDecision;

export type Entry =
  | { kind: 'round'; round: Round }
  | { kind: 'checkpoint'; decision: CheckpointDecision; sha: string; note: string };

/** 記録がレビュー・振り返りの対象にした HEAD の SHA。 */
export const entrySha = (entry: Entry): string =>
  entry.kind === 'round' ? entry.round.sha : entry.sha;

/** reachable に含まれる SHA の記録だけを、順序を保って残す。 */
export const entriesWithin = (entries: Entry[], reachable: ReadonlySet<string>): Entry[] =>
  entries.filter((entry) => reachable.has(entrySha(entry)));

export const roundsOf = (entries: Entry[]): Round[] =>
  entries.flatMap((entry) => (entry.kind === 'round' ? [entry.round] : []));

// ---- 記録形式 -------------------------------------------------------------
// 1 行 1 件。ラウンドは "<件数> <sha> [codex|fallback] [accepted]"、
// 振り返りは "checkpoint <decision> <sha> <診断メモ>"（メモは省略されることがある）。

// SHA-1(40桁)・SHA-256(64桁)のどちらでも読めるようにする。
const SHA = '[0-9a-f]{40}|[0-9a-f]{64}';
const ROUND_LINE = new RegExp(`^(\\d+)\\s+(${SHA})((?:\\s+(?:${ROUND_FLAGS.join('|')}))*)$`);
const CHECKPOINT_LINE = new RegExp(
  `^checkpoint\\s+(${CHECKPOINT_DECISIONS.join('|')})\\s+(${SHA})(?:\\s+(.+))?$`,
);

function parseEntry(line: string): Entry | null {
  const text = line.trim();
  const round = text.match(ROUND_LINE);
  if (round) {
    const flags = round[3].trim().split(/\s+/).filter(isRoundFlag);
    return { kind: 'round', round: roundFromFlags(Number(round[1]), round[2], flags) };
  }
  const checkpoint = text.match(CHECKPOINT_LINE);
  if (checkpoint && isCheckpointDecision(checkpoint[1])) {
    return {
      kind: 'checkpoint',
      decision: checkpoint[1],
      sha: checkpoint[2],
      note: checkpoint[3] ?? '',
    };
  }
  return null;
}

export const parseEntries = (text: string): Entry[] =>
  text
    .split('\n')
    .map(parseEntry)
    .filter((entry): entry is Entry => entry !== null);

/** 診断メモは 1 行で持つ。改行や連続する空白は 1 つの空白に畳む。 */
export const normalizeNote = (note: string): string => note.replace(/\s+/g, ' ').trim();

function formatEntry(entry: Entry): string {
  if (entry.kind === 'checkpoint') {
    const note = normalizeNote(entry.note);
    const head = `checkpoint ${entry.decision} ${entry.sha}`;
    return note ? `${head} ${note}` : head;
  }
  const flags = flagsOf(entry.round).join(' ');
  const head = `${entry.round.count} ${entry.round.sha}`;
  return flags ? `${head} ${flags}` : head;
}

export const formatEntries = (entries: Entry[]): string =>
  `${entries.map(formatEntry).join('\n')}\n`;

// ---- 収束 -----------------------------------------------------------------

/**
 * 収束の判定: 2 ラウンド以上あり、最後のラウンドが codex review（codex が使えない環境では
 * fallback のレビュー）で現在の HEAD をレビューしたものであり、かつ「指摘 0 件」または
 * 「ユーザーが残る指摘を受け入れた(accepted)」（`.claude/rules/pr-self-review.md` の必須条件）。
 *
 * 「いずれかのラウンドが codex」ではなく「最後のラウンドが codex」を要求する: 前者だと
 * 古いコミットに対する codex の指摘ありラウンドの後、別コミットへ進んだ状態を通常の
 * ラウンドだけで収束させられてしまい、最後のレビュアーが最終形を見ないまま通ってしまう。
 *
 * accepted を認めるのは、途中収束（直しても指摘の根本原因が変わらない）をユーザーが受け入れた
 * 場合に、実際には指摘が残っているのに 0 件と偽って記録させないため。
 */
export const MIN_ROUNDS = 2;
export type Convergence =
  | { kind: 'converged' }
  | { kind: 'too_few'; missing: number }
  | { kind: 'not_final_reviewer' }
  | { kind: 'findings_left' }
  | { kind: 'stale_sha' };
export function judgeConvergence(rounds: Round[], currentSha: string): Convergence {
  const last = rounds.at(-1);
  if (last === undefined || rounds.length < MIN_ROUNDS) {
    return { kind: 'too_few', missing: MIN_ROUNDS - rounds.length };
  }
  if (last.reviewer === 'other') return { kind: 'not_final_reviewer' };
  if (last.count !== 0 && !last.accepted) return { kind: 'findings_left' };
  if (last.sha !== currentSha) return { kind: 'stale_sha' };
  return { kind: 'converged' };
}
export const isConverged = (rounds: Round[], currentSha: string): boolean =>
  judgeConvergence(rounds, currentSha).kind === 'converged';

export function assertNever(value: never): never {
  throw new Error(`未対応の分岐です: ${JSON.stringify(value)}`);
}

/** 収束していない理由の文言。記録コマンドと PR 作成のゲートが同じ文言を出す。 */
export function convergenceReason(
  convergence: Exclude<Convergence, { kind: 'converged' }>,
): string {
  switch (convergence.kind) {
    case 'too_few':
      return `ラウンドが ${MIN_ROUNDS} 回に達していません（あと ${convergence.missing} ラウンド）`;
    case 'not_final_reviewer':
      return '最後のラウンドが codex review（codex が使えない環境では fallback のレビュー）ではありません';
    case 'findings_left':
      return '最後のラウンドに指摘が残っています（ユーザーが受け入れた場合は accepted を付けて記録する）';
    case 'stale_sha':
      return '収束後に別のコミットが乗っています。現在の HEAD で codex review（codex が使えない環境では fallback のレビュー）が必要です';
    default:
      return assertNever(convergence);
  }
}

// ---- 振り返り -------------------------------------------------------------

/**
 * 直近の振り返りから数えて、このラウンド数に達したら次の振り返りが済むまで、収束しない
 * ラウンドを記録させない。収束しないレビューループは、エージェント自身が「収束していない」と
 * 気づく前に何ラウンドも回り続けるため、気づきに頼らず一定間隔で必ず立ち止まらせる。
 */
export const CHECKPOINT_INTERVAL = 3;
/**
 * 直近の収束より後のラウンドがこの数に達したら、指摘件数の傾向に関係なく、振り返りで方針を変えずに
 * 続けること（continue）を認めず、見直し（rethink-before-asking）を必須にする。件数は確率的に
 * 減ることがあり、レビューが長引いた事実そのものが、構造の見直しを促す十分な合図になる。
 * 振り返り間隔の整数倍にするので、この閾値に達した以降の振り返りは、すべて見直しが必須になる。
 */
export const LONG_REVIEW_ROUNDS = CHECKPOINT_INTERVAL * 2;
/** 診断メモの最小文字数。指摘の分類・構造的原因・他の解決策の検討を 1 文は書かせる。 */
export const MIN_NOTE_LENGTH = 30;

/** 通常の続行を止めて、再計画またはユーザー確認が必要になる理由。 */
export type CheckpointReason = { kind: 'stalled' } | { kind: 'long'; totalRounds: number };

interface Progress {
  /** 直近の振り返り以降のラウンドの指摘件数。 */
  counts: number[];
  /** このブランチで直近の収束より後に記録したラウンドの総数。 */
  totalRounds: number;
}
export type ClearState = Progress & { status: 'clear' };
/** 振り返りが済むまで、収束しないラウンドを記録できない。 */
export type DueState = Progress & { status: 'due'; reason: CheckpointReason | null };
export type CheckpointState = ClearState | DueState;

/** 直近の窓で、最後の件数が窓内の最良値を更新していない。最後が 0 件か accepted なら停滞ではない。 */
function isStalled(recent: Round[]): boolean {
  const last = recent.at(-1);
  if (last === undefined || last.count === 0 || last.accepted) return false;
  return last.count >= Math.min(...recent.slice(0, -1).map((round) => round.count));
}

/** 末尾から checkpoint エントリを探す。`.claude/hooks/` は root tsconfig の対象外で、`findLastIndex` を解決できる保証が無い。 */
function lastCheckpointIndex(entries: Entry[]): number {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (entries[index].kind === 'checkpoint') return index;
  }
  return -1;
}

/**
 * 収束したラウンド（PR 作成ゲートの証跡を書いた時点）の直後の位置。無ければ 0。
 * ラウンドは記録した時点の HEAD をレビューするので、そこまでのラウンドで収束を判定する。
 */
function afterLastConvergence(entries: Entry[]): number {
  let boundary = 0;
  const rounds: Round[] = [];
  entries.forEach((entry, index) => {
    if (entry.kind !== 'round') return;
    rounds.push(entry.round);
    if (isConverged(rounds, entry.round.sha)) boundary = index + 1;
  });
  return boundary;
}

/**
 * 振り返りの窓とラウンドの総数は、直近の収束より後の記録だけで数える。収束で PR 作成前の
 * レビューは区切りがつき、PR 作成後の外部指摘への対応は新しいレビューとして始まる。収束前の
 * ラウンドまで数えると、PR 作成後の最初の修正ラウンドから振り返りや長期化の判定に掛かる。
 * 記録ファイルは書き換えないので、外部指摘の履歴が保存した位置（pr-feedback-policy.ts）はずれない。
 */
export function checkpointState(allEntries: Entry[]): CheckpointState {
  const entries = allEntries.slice(afterLastConvergence(allEntries));
  const lastCheckpoint = lastCheckpointIndex(entries);
  const window = roundsOf(entries.slice(lastCheckpoint + 1));
  const counts = window.map((round) => round.count);
  const totalRounds = roundsOf(entries).length;
  if (window.length < CHECKPOINT_INTERVAL) return { status: 'clear', counts, totalRounds };
  // 長期化したレビューは、件数が停滞しているかに関係なく、方針を変えずに続けることを認めない。
  const reason: CheckpointReason | null =
    totalRounds >= LONG_REVIEW_ROUNDS
      ? { kind: 'long', totalRounds }
      : isStalled(window.slice(-CHECKPOINT_INTERVAL))
        ? { kind: 'stalled' }
        : null;
  return { status: 'due', counts, totalRounds, reason };
}

// ---- 判定 -----------------------------------------------------------------

export type RoundVerdict =
  /** 記録してよい。entries は追記後の全記録、next は追記後の振り返りの状態。 */
  | { kind: 'record'; entries: Entry[]; convergence: Convergence; next: CheckpointState }
  /** 振り返りが済むまで記録できない。 */
  | { kind: 'blocked'; state: DueState };

/**
 * 収束するラウンドは止めない。止めるのは、振り返りをせずに収束しないループを続けることだけ。
 * ブロックしたラウンドは記録しないので、呼び出し側は振り返りの後に同じラウンドを記録し直す。
 * 保留したラウンドは次の窓の最初のラウンドになり、その傾向は次の振り返りで判定する。
 * 振り返りが判定するのは、記録済みの窓のラウンドだけである。
 */
export function judgeRound(entries: Entry[], round: Round): RoundVerdict {
  const appended: Entry[] = [...entries, { kind: 'round', round }];
  const convergence = judgeConvergence(roundsOf(appended), round.sha);
  const before = checkpointState(entries);
  if (before.status === 'due' && convergence.kind !== 'converged') {
    return { kind: 'blocked', state: before };
  }
  return { kind: 'record', entries: appended, convergence, next: checkpointState(appended) };
}

export type CheckpointRejection =
  | { kind: 'not_due'; counts: number[] }
  /** 停滞・長期化しているのに、方針を変えずに続けようとした。 */
  | { kind: 'must_rethink'; reason: CheckpointReason; counts: number[] }
  /** ユーザーに聞く前、または停滞・長期化で方針を変える前に、見直しの記録が要る。 */
  | { kind: 'needs_deliberation'; decision: CheckpointDecision }
  /** 見直しの記録の結論（聞く・進める）と、記録しようとした決定が合わない。 */
  | { kind: 'outcome_mismatch'; outcome: DeliberationOutcome; decision: CheckpointDecision }
  /** 前の振り返りで使った見直しの記録を、もう一度使おうとした。 */
  | { kind: 'reused_deliberation' }
  | { kind: 'note_too_short' };
export type CheckpointVerdict =
  /** entries は追記後の全記録、entry は追記した振り返り。 */
  | { kind: 'accept'; entries: Entry[]; entry: Entry }
  | { kind: 'reject'; rejection: CheckpointRejection };

/**
 * 見直しの記録（rethink-before-asking スキル、deliberation.ts が検査する）の結論。
 * ask はユーザーに聞く、proceed は推奨案で進めて報告する。記録が無い・検査に通らないときは null。
 */
export type DeliberationOutcome = 'ask' | 'proceed';

/** 検査を通った見直しの記録。digest は記録の指紋で、振り返りのメモの先頭に残す。 */
export interface DeliberationRef {
  outcome: DeliberationOutcome;
  digest: string;
}

export const deliberationTag = (ref: DeliberationRef): string => `[見直し ${ref.outcome} ${ref.digest}]`;

/** 記録の指紋が、前の振り返り・相談のメモに残っているか。結論に関係なく、同じ記録は 1 回しか使えない。 */
export const usesDeliberation = (note: string, ref: DeliberationRef): boolean =>
  [...note.matchAll(/\[見直し (?:ask|proceed) ([0-9a-f]+)\]/gu)].some(
    (match) => match[1] === ref.digest,
  );

/**
 * 停滞・長期化（reason あり）では、方針を変えずに続ける continue を受理しない。その代わり、
 * 見直しを済ませたうえで、ユーザーに聞いた（asked）か、聞かずに進めてよい条件を満たす推奨案へ
 * 方針を変えた（replan）かを記録する。どちらにするかは見直しの記録の結論に従う。
 * asked は、振り返りの時期や理由に関係なく、見直しの記録を要する。選択肢を出す前に作業側で
 * 前例と設計を見直しておく、という本人の方針（TKT-313）を、記録の形で確かめるため。
 */
export function judgeCheckpoint(
  entries: Entry[],
  decision: CheckpointDecision,
  note: string,
  sha: string,
  deliberation: DeliberationRef | null = null,
  /** 使い回しを調べる記録。レビュー範囲で絞る前の全記録を渡す（rebase などで範囲から外れた振り返りも含める）。 */
  history: Entry[] = entries,
): CheckpointVerdict {
  const state = checkpointState(entries);
  if (state.status === 'clear') {
    return { kind: 'reject', rejection: { kind: 'not_due', counts: state.counts } };
  }
  if (state.reason !== null && decision === 'continue') {
    return {
      kind: 'reject',
      rejection: { kind: 'must_rethink', reason: state.reason, counts: state.counts },
    };
  }
  const needsDeliberation = decision === ASKED || (state.reason !== null && decision === 'replan');
  if (needsDeliberation && deliberation === null) {
    return { kind: 'reject', rejection: { kind: 'needs_deliberation', decision } };
  }
  // 記録を渡したなら、定期の振り返りでも結論に従わせる。ask の記録で replan を選ぶと、
  // 要件を緩める案などを聞かずに進められてしまうため。
  if (deliberation !== null) {
    const expected: CheckpointDecision = deliberation.outcome === 'ask' ? ASKED : 'replan';
    if (decision !== expected) {
      return {
        kind: 'reject',
        rejection: { kind: 'outcome_mismatch', outcome: deliberation.outcome, decision },
      };
    }
    if (
      history.some((entry) => entry.kind === 'checkpoint' && usesDeliberation(entry.note, deliberation))
    ) {
      return { kind: 'reject', rejection: { kind: 'reused_deliberation' } };
    }
  }
  const text = normalizeNote(note);
  if (text.length < MIN_NOTE_LENGTH) {
    return { kind: 'reject', rejection: { kind: 'note_too_short' } };
  }
  const recorded = deliberation === null ? text : `${deliberationTag(deliberation)} ${text}`;
  const entry: Entry = { kind: 'checkpoint', decision, sha, note: recorded };
  return { kind: 'accept', entries: [...entries, entry], entry };
}
