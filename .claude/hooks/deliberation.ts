#!/usr/bin/env bun
/**
 * ユーザーに選択肢を出す前の見直し（rethink-before-asking スキル）の記録を検査し、質問文を作る。
 *
 * 見直しの記録は JSON ファイル 1 つで、エージェントが書く。中身の質は AI の判断に頼るしかないが、
 * 「前例を出典付きで調べたか」「問題を構造で消す案を検討したか」「案を見せない独立の見直しを
 * 済ませたか」「推奨案が、聞かずに進めてよい条件を満たすか」は形で判定できる。ここではその形だけを
 * 決定的に検査する。質問文はこの記録から作るので、記録と本人に見せる文がずれない。
 *
 * 使い方:
 *   bun deliberation.ts check <記録ファイル>    検査だけ行う（問題があれば終了コード 1）
 *   bun deliberation.ts render <記録ファイル>   検査して、本人に送る文を出力する
 *
 * 書き方は .claude/skills/rethink-before-asking/SKILL.md を参照。
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/** 独立の見直しを何回まで回すか。これで変わらなければ、本人に聞く。 */
export const MAX_REVIEW_PASSES = 3;
export const MIN_PRECEDENTS = 2;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 3;

export const OUTCOMES = ['ask', 'proceed'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/**
 * 独立の見直しの結果。adopted は独立に出た設計の方が良く、推奨を差し替えた。
 * same は推奨と同じ設計に行き着いた。inferior は推奨より劣る設計だった。
 */
export const VERDICTS = ['adopted', 'same', 'inferior'] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface Precedent {
  url: string;
  finding: string;
}

export interface Option {
  name: string;
  approach: string;
  /** この案で消える問題・指摘。 */
  removes: string;
  cost: string;
  /** この案で残るリスク・消えない問題。 */
  risk: string;
  /** 問題の発生源を構造（型・境界・一本化・公式の仕組み・要件の削減など）で消す案か。 */
  structural: boolean;
  /** 元の依頼の範囲に収まるか。 */
  withinRequest: boolean;
  /** 後から戻せるか。 */
  reversible: boolean;
  /** 要件を緩めるか。 */
  loosensRequirement: boolean;
  /** お金がかかるか。 */
  costsMoney: boolean;
}

export interface ReviewPass {
  /** 案を見せずに問題だけを渡したエージェントが出した設計。 */
  design: string;
  verdict: Verdict;
  note: string;
}

export interface Deliberation {
  /** 何を決めるのか。守る要件・制約も書く。 */
  problem: string;
  precedents: Precedent[];
  options: Option[];
  recommendation: { option: string; reason: string; whyNotOthers: string };
  independentReview: ReviewPass[];
  /** ask はユーザーに聞く。proceed は推奨案で進めて報告する。 */
  outcome: Outcome;
}

export type ParseResult = { ok: true; record: Deliberation } | { ok: false; errors: string[] };

const MIN_TEXT = 10;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 説明用に予約されたドメイン（RFC 2606・6761）。実際に読んだページの出典にはならない。 */
const RESERVED_HOST = /(?:^|\.)(?:example\.(?:com|net|org)|example|test|invalid|localhost)$/u;

function httpsUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    const host = hostOf(url);
    if (url.protocol !== 'https:' || !host.includes('.') || IP_HOST.test(host)) return null;
    return RESERVED_HOST.test(host) ? null : url;
  } catch {
    return null;
  }
}

/** IP アドレスで書いた出典は、公開された前例のページとみなさない。 */
const IP_HOST = /^(?:\d+\.){3}\d+$|^\[/u;

/** 末尾のドット（example.com.）は同じホストを指すので落として比べる。 */
const hostOf = (url: URL): string => url.hostname.replace(/\.+$/u, '').toLowerCase();

/** 計測用のクエリ。ページの中身を変えないので、出典の比較では落とす。 */
const TRACKING_PARAM = /^(?:utm_.+|fbclid|gclid|ref|ref_src)$/u;

/**
 * 出典の比較と記録の指紋に使う URL の正規形。同じページを別の出典に数えないよう、ホスト末尾のドット・
 * フラグメント・パス末尾のスラッシュ・計測用のクエリを落とし、残るクエリは並べ替える。
 * ページをクエリで選ぶサイト（item?id=1 と item?id=2 など）は別の出典のまま残る。
 */
export function sourceKey(url: URL): string {
  const params = [...url.searchParams]
    .filter(([key]) => !TRACKING_PARAM.test(key))
    .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
  const query = params.length === 0 ? '' : `?${new URLSearchParams(params).toString()}`;
  const port = url.port === '' ? '' : `:${url.port}`;
  return `${hostOf(url)}${port}${url.pathname.replace(/\/+$/u, '')}${query}`;
}

/** 推奨案が、ユーザーに聞かずに進めてよい条件。どれか 1 つでも外れたら聞く。 */
export function proceedBlockers(option: Option): string[] {
  const blockers: string[] = [];
  if (!option.withinRequest) blockers.push('元の依頼の範囲を超える');
  if (!option.reversible) blockers.push('後から戻せない');
  if (option.loosensRequirement) blockers.push('要件を緩める');
  if (option.costsMoney) blockers.push('お金がかかる');
  return blockers;
}

/** 独立の見直しが収束したか。最後の回で推奨が差し替わっていなければ収束。 */
export function reviewConverged(passes: ReviewPass[]): boolean {
  const last = passes.at(-1);
  return last !== undefined && last.verdict !== 'adopted';
}

export function parseDeliberation(input: unknown): ParseResult {
  const errors: string[] = [];
  const text = (owner: Record<string, unknown>, key: string, where: string): string => {
    const value = owner[key];
    if (typeof value !== 'string' || value.trim().length < MIN_TEXT) {
      errors.push(`${where}.${key} は ${MIN_TEXT} 文字以上の文字列で書いてください`);
      return '';
    }
    return value.trim();
  };
  const flag = (owner: Record<string, unknown>, key: string, where: string): boolean => {
    const value = owner[key];
    if (typeof value !== 'boolean') {
      errors.push(`${where}.${key} は true か false で書いてください`);
      return false;
    }
    return value;
  };

  if (!isObject(input))
    return { ok: false, errors: ['記録は JSON のオブジェクトで書いてください'] };

  const problem = text(input, 'problem', '記録');

  const precedents: Precedent[] = [];
  const sources = new Set<string>();
  if (!Array.isArray(input.precedents)) {
    errors.push('precedents は配列で書いてください');
  } else {
    input.precedents.forEach((raw, index) => {
      const where = `precedents[${index}]`;
      if (!isObject(raw)) {
        errors.push(`${where} はオブジェクトで書いてください`);
        return;
      }
      const url = typeof raw.url === 'string' ? raw.url.trim() : '';
      const parsed = httpsUrl(url);
      if (parsed === null) {
        errors.push(
          `${where}.url は実際に読んだページの https の URL で書いてください（example.com などの説明用ドメインと IP アドレスは使えません）`,
        );
      } else {
        sources.add(sourceKey(parsed));
      }
      precedents.push({ url, finding: text(raw, 'finding', where) });
    });
    const distinct = sources.size;
    if (distinct < MIN_PRECEDENTS) {
      errors.push(
        `前例は別々の出典を ${MIN_PRECEDENTS} 件以上書いてください（今は ${distinct} 件）`,
      );
    }
  }

  const options: Option[] = [];
  if (!Array.isArray(input.options)) {
    errors.push('options は配列で書いてください');
  } else {
    input.options.forEach((raw, index) => {
      const where = `options[${index}]`;
      if (!isObject(raw)) {
        errors.push(`${where} はオブジェクトで書いてください`);
        return;
      }
      const name = typeof raw.name === 'string' ? raw.name.trim() : '';
      if (name.length === 0) errors.push(`${where}.name を書いてください`);
      options.push({
        name,
        approach: text(raw, 'approach', where),
        removes: text(raw, 'removes', where),
        cost: text(raw, 'cost', where),
        risk: text(raw, 'risk', where),
        structural: flag(raw, 'structural', where),
        withinRequest: flag(raw, 'withinRequest', where),
        reversible: flag(raw, 'reversible', where),
        loosensRequirement: flag(raw, 'loosensRequirement', where),
        costsMoney: flag(raw, 'costsMoney', where),
      });
    });
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
      errors.push(
        `案は ${MIN_OPTIONS}〜${MAX_OPTIONS} 個にしてください（今は ${options.length} 個）`,
      );
    }
    if (new Set(options.map((option) => option.name)).size !== options.length) {
      errors.push('案の name が重複しています');
    }
    if (!options.some((option) => option.structural)) {
      errors.push(
        '問題の発生源を構造で消す案（structural: true）が 1 つもありません。型・境界・一本化・公式の仕組み・要件の削減などで、問題そのものを無くせないか検討してください',
      );
    }
  }

  let recommendation: Deliberation['recommendation'] = { option: '', reason: '', whyNotOthers: '' };
  if (!isObject(input.recommendation)) {
    errors.push('recommendation はオブジェクトで書いてください');
  } else {
    const option =
      typeof input.recommendation.option === 'string' ? input.recommendation.option.trim() : '';
    if (!options.some((candidate) => candidate.name === option)) {
      errors.push('recommendation.option は options のどれかの name と同じにしてください');
    }
    recommendation = {
      option,
      reason: text(input.recommendation, 'reason', 'recommendation'),
      whyNotOthers: text(input.recommendation, 'whyNotOthers', 'recommendation'),
    };
  }

  const independentReview: ReviewPass[] = [];
  if (!Array.isArray(input.independentReview)) {
    errors.push('independentReview は配列で書いてください');
  } else {
    input.independentReview.forEach((raw, index) => {
      const where = `independentReview[${index}]`;
      if (!isObject(raw)) {
        errors.push(`${where} はオブジェクトで書いてください`);
        return;
      }
      const verdict = raw.verdict;
      if (!VERDICTS.some((candidate) => candidate === verdict)) {
        errors.push(`${where}.verdict は ${VERDICTS.join(' / ')} のどれかにしてください`);
      }
      independentReview.push({
        design: text(raw, 'design', where),
        verdict: VERDICTS.find((candidate) => candidate === verdict) ?? 'adopted',
        note: text(raw, 'note', where),
      });
    });
    if (independentReview.length === 0) {
      errors.push(
        '独立の見直し（案を見せずに問題だけを渡したエージェントの設計との比較）を 1 回以上行ってください',
      );
    } else if (independentReview.length > MAX_REVIEW_PASSES) {
      errors.push(`独立の見直しは ${MAX_REVIEW_PASSES} 回までです`);
    } else if (
      !reviewConverged(independentReview) &&
      independentReview.length < MAX_REVIEW_PASSES
    ) {
      errors.push(
        '最後の見直しで推奨を差し替えています（adopted）。差し替えた案を前提に、もう一度独立の見直しを行ってください',
      );
    }
  }

  const outcome = input.outcome;
  if (!OUTCOMES.some((candidate) => candidate === outcome)) {
    errors.push(`outcome は ${OUTCOMES.join(' / ')} のどちらかにしてください`);
  }
  if (outcome === 'proceed' && errors.length === 0) {
    const recommended = options.find((option) => option.name === recommendation.option);
    const blockers = recommended === undefined ? [] : proceedBlockers(recommended);
    if (blockers.length > 0) {
      errors.push(
        `推奨案は${blockers.join('・')}ので、聞かずに進められません。outcome を ask にしてください`,
      );
    }
    if (!reviewConverged(independentReview)) {
      errors.push(
        `独立の見直しが ${MAX_REVIEW_PASSES} 回で収束していないので、聞かずに進められません。outcome を ask にしてください`,
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      problem,
      precedents,
      options,
      recommendation,
      independentReview,
      outcome: outcome === 'proceed' ? 'proceed' : 'ask',
    },
  };
}

function optionLine(option: Option, index: number, recommended: boolean): string {
  const traits = [
    option.reversible ? '後から戻せる' : '後から戻せない',
    ...(option.loosensRequirement ? ['要件を緩める'] : []),
    ...(option.costsMoney ? ['お金がかかる'] : []),
    ...(option.withinRequest ? [] : ['依頼の範囲を超える']),
  ];
  return (
    `${index + 1}. **${option.name}${recommended ? '（おすすめ）' : ''}:** ${option.approach}` +
    ` 消える問題: ${option.removes} コスト: ${option.cost} 残るリスク: ${option.risk}（${traits.join('、')}）`
  );
}

/** 本人に送る文。ask なら質問、proceed なら進める方針の報告。 */
export function renderMessage(record: Deliberation): string {
  const recommended = record.options.find((option) => option.name === record.recommendation.option);
  const passes = record.independentReview.length;
  const lines: string[] = [];
  if (record.outcome === 'proceed') {
    lines.push(`見直しの結果、「${record.recommendation.option}」で進めます。`, '');
  } else {
    lines.push(
      `どの方針で進めるか決めてください。おすすめは「${record.recommendation.option}」です。`,
      '',
    );
  }
  lines.push(`**決めること:** ${record.problem}`, '', '**前例**');
  for (const precedent of record.precedents) {
    lines.push(`- [${new URL(precedent.url).hostname}](${precedent.url}): ${precedent.finding}`);
  }
  lines.push('', '**案**');
  record.options.forEach((option, index) => {
    lines.push(optionLine(option, index, option.name === recommended?.name));
  });
  lines.push(
    '',
    `**おすすめの理由:** ${record.recommendation.reason} ${record.recommendation.whyNotOthers}`,
    `案を見せない独立の見直しを ${passes} 回行い、${reviewConverged(record.independentReview) ? 'これより良い設計は出ませんでした' : `${MAX_REVIEW_PASSES} 回でも推奨が定まりませんでした`}。`,
  );
  return lines.join('\n');
}

/**
 * 記録の指紋。振り返りの記録に残し、同じ見直しの記録を別の振り返りに使い回していないかを確かめる。
 * 検査済みの中身を正規化して作るので、JSON の書式・項目の並び・文中の空白の連なり・URL の書き方
 * （sourceKey が同じとみなすもの）を変えただけでは別の記録にならない。文言を変えれば別の記録になる。
 */
export function deliberationDigest(record: Deliberation): string {
  const canonical = JSON.stringify(record, (key, value) => {
    if (typeof value !== 'string') return value;
    if (key === 'url') {
      const url = httpsUrl(value);
      return url === null ? value : sourceKey(url);
    }
    return value.replace(/\s+/gu, ' ').trim();
  });
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

export type ReadResult =
  | { ok: true; record: Deliberation; digest: string }
  | { ok: false; errors: string[] };

export async function readDeliberation(path: string): Promise<ReadResult> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    return { ok: false, errors: [`記録ファイル ${path} を読めません`] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, errors: [`記録ファイル ${path} が JSON として読めません`] };
  }
  const result = parseDeliberation(parsed);
  return result.ok ? { ...result, digest: deliberationDigest(result.record) } : result;
}

export const DELIBERATION_FLAG = '--deliberation';

/**
 * 記録用の CLI の引数から `--deliberation <ファイル>` を取り出して検査する。
 * 指定が無ければ deliberation は null。値の欠けや検査の失敗は errors で返す。
 */
export async function takeDeliberationArg(
  args: string[],
): Promise<
  | { ok: true; deliberation: { outcome: Outcome; digest: string } | null; rest: string[] }
  | { ok: false; errors: string[] }
> {
  const index = args.indexOf(DELIBERATION_FLAG);
  if (index === -1) return { ok: true, deliberation: null, rest: args };
  const path = args[index + 1];
  if (path === undefined)
    return { ok: false, errors: [`${DELIBERATION_FLAG} の後に記録ファイルを指定してください`] };
  if (args.indexOf(DELIBERATION_FLAG, index + 1) !== -1) {
    return { ok: false, errors: [`${DELIBERATION_FLAG} は 1 回だけ指定してください`] };
  }
  const result = await readDeliberation(path);
  if (!result.ok) return result;
  return {
    ok: true,
    deliberation: { outcome: result.record.outcome, digest: result.digest },
    rest: [...args.slice(0, index), ...args.slice(index + 2)],
  };
}

export const deliberationErrorText = (errors: string[]): string =>
  `見直しの記録に足りないところがあります（.claude/skills/rethink-before-asking/SKILL.md）:\n- ${errors.join('\n- ')}`;

if (import.meta.main) {
  const [mode, path] = process.argv.slice(2);
  if ((mode !== 'check' && mode !== 'render') || path === undefined) {
    console.error('使い方: bun deliberation.ts <check|render> <記録ファイル>');
    process.exit(1);
  }
  const result = await readDeliberation(path);
  if (!result.ok) {
    console.error(deliberationErrorText(result.errors));
    process.exit(1);
  }
  console.log(
    mode === 'render'
      ? renderMessage(result.record)
      : `見直しの記録は揃っています（outcome: ${result.record.outcome}）。`,
  );
}
