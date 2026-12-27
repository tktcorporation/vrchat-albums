import { describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type Deliberation,
  MAX_REVIEW_PASSES,
  parseDeliberation,
  proceedBlockers,
  deliberationDigest,
  readDeliberation,
  renderMessage,
  takeDeliberationArg,
} from './deliberation';

/** スキルに載せている記録の例。ドキュメントの例が検査に通らなくなったら、ここで気づく。 */
const examplePath = join(import.meta.dir, '../skills/rethink-before-asking/example.json');
const example: Deliberation = await Bun.file(examplePath).json();
/** 例の URL は説明用ドメインなので、実在しうるドメインに差し替えた記録を基準にする。 */
const valid: Deliberation = {
  ...example,
  precedents: example.precedents.map((precedent, index) => ({
    ...precedent,
    url: `https://docs.source${index}.dev/page`,
  })),
};
const clone = (): Deliberation => structuredClone(valid);

function errorsOf(input: unknown): string[] {
  const result = parseDeliberation(input);
  return result.ok ? [] : result.errors;
}

describe('parseDeliberation', () => {
  test('スキルの例は、出典を実在しうる URL に替えれば検査に通る', () => {
    expect(parseDeliberation(valid).ok).toBe(true);
  });

  test('スキルの例をそのまま渡しても通らない（説明用ドメインは出典にならない）', () => {
    expect(errorsOf(example).join('\n')).toContain('説明用ドメイン');
    for (const host of ['example.org', 'example.com.', 'docs.example', 'site.test', 'a.invalid']) {
      const record = clone();
      record.precedents[0].url = `https://${host}/page`;
      expect(errorsOf(record).join('\n')).toContain('説明用ドメイン');
    }
  });

  test('クエリでページを選ぶサイトの別ページは、別の出典として数える', () => {
    const record = clone();
    record.precedents[0].url = 'https://news.ycombinator.com/item?id=1';
    record.precedents[1].url = 'https://news.ycombinator.com/item?id=2&utm_source=x';
    expect(parseDeliberation(record).ok).toBe(true);
    const ports = clone();
    ports.precedents[0].url = 'https://docs.source9.dev:8443/page';
    ports.precedents[1].url = 'https://docs.source9.dev/page';
    expect(parseDeliberation(ports).ok).toBe(true);
  });

  test('IP アドレスの出典は通さない', () => {
    for (const host of ['127.0.0.1', '10.0.0.1', '[::1]']) {
      const record = clone();
      record.precedents[0].url = `https://${host}/page`;
      expect(errorsOf(record).join('\n')).toContain('IP アドレス');
    }
  });

  test('フラグメント・クエリ・末尾のスラッシュ・ホスト末尾のドットだけが違う URL は同じ出典とみなす', () => {
    const base = valid.precedents[0].url;
    const dotted = base.replace('.dev/', '.dev./');
    for (const variant of [`${base}#section`, `${base}?utm_source=x`, `${base}/`, dotted]) {
      const record = clone();
      record.precedents[1].url = variant;
      expect(errorsOf(record).join('\n')).toContain('別々の出典を 2 件以上');
    }
  });

  test('前例は別々の https の出典が 2 件以上要る', () => {
    const record = clone();
    record.precedents[1] = { ...record.precedents[1], url: record.precedents[0].url };
    expect(errorsOf(record).join('\n')).toContain('別々の出典を 2 件以上');

    const insecure = clone();
    insecure.precedents[0].url = 'http://example.com/page';
    expect(errorsOf(insecure).join('\n')).toContain('https の URL');
  });

  test('構造で問題を消す案が 1 つも無ければ通さない', () => {
    const record = clone();
    for (const option of record.options) option.structural = false;
    expect(errorsOf(record).join('\n')).toContain('構造で消す案');
  });

  test('案は 2〜3 個で、名前は重複しない', () => {
    const one = clone();
    one.options = one.options.slice(0, 1);
    expect(errorsOf(one).join('\n')).toContain('2〜3 個');

    const dup = clone();
    dup.options[1].name = dup.options[0].name;
    expect(errorsOf(dup).join('\n')).toContain('重複');
  });

  test('推奨は案のどれかを指す', () => {
    const record = clone();
    record.recommendation.option = '存在しない案';
    expect(errorsOf(record).join('\n')).toContain('recommendation.option');
  });

  test('独立の見直しが無ければ通さない', () => {
    const record = clone();
    record.independentReview = [];
    expect(errorsOf(record).join('\n')).toContain('独立の見直し');
  });

  test('最後の見直しで推奨を差し替えたら、上限までは見直しを続けさせる', () => {
    const record = clone();
    record.outcome = 'ask';
    record.independentReview = [{ ...record.independentReview[0], verdict: 'adopted' }];
    expect(errorsOf(record).join('\n')).toContain('もう一度独立の見直し');

    const atLimit = clone();
    atLimit.outcome = 'ask';
    atLimit.independentReview = Array.from({ length: MAX_REVIEW_PASSES }, () => ({
      ...atLimit.independentReview[0],
      verdict: 'adopted' as const,
    }));
    expect(parseDeliberation(atLimit).ok).toBe(true);
  });

  test('見直しが上限でも収束していなければ、聞かずに進めることはできない', () => {
    const record = clone();
    record.independentReview = Array.from({ length: MAX_REVIEW_PASSES }, () => ({
      ...record.independentReview[0],
      verdict: 'adopted' as const,
    }));
    expect(errorsOf(record).join('\n')).toContain('収束していない');
  });

  test('推奨案が要件を緩める・戻せない・費用がかかる・依頼の範囲を超えるなら、proceed は通さない', () => {
    for (const change of [
      { loosensRequirement: true },
      { reversible: false },
      { costsMoney: true },
      { withinRequest: false },
    ]) {
      const record = clone();
      Object.assign(record.options[0], change);
      expect(errorsOf(record).join('\n')).toContain('outcome を ask');
      record.outcome = 'ask';
      expect(parseDeliberation(record).ok).toBe(true);
    }
  });

  test('短すぎる説明は通さない', () => {
    const record = clone();
    record.options[0].risk = 'なし';
    expect(errorsOf(record).join('\n')).toContain('options[0].risk');
  });
});

describe('proceedBlockers', () => {
  test('聞かずに進めてよい案には何も返さない', () => {
    expect(proceedBlockers(example.options[0])).toEqual([]);
  });
});

describe('renderMessage', () => {
  test('proceed は進める方針の報告になり、前例・案・見直しの回数を含む', () => {
    const message = renderMessage(example);
    expect(message.split('\n')[0]).toBe('見直しの結果、「段に分けた正規化」で進めます。');
    expect(message).toContain('[example.com](https://example.com/tts-normalization-pipeline)');
    expect(message).toContain('1. **段に分けた正規化（おすすめ）:**');
    expect(message).toContain('2. **今の規則の修正を続ける:**');
    expect(message).toContain('独立の見直しを 1 回行い、これより良い設計は出ませんでした');
  });

  test('ask は決めてほしいことを先頭に置く', () => {
    const record = clone();
    record.outcome = 'ask';
    record.options[0].costsMoney = true;
    const message = renderMessage(record);
    expect(message.split('\n')[0]).toBe(
      'どの方針で進めるか決めてください。おすすめは「段に分けた正規化」です。',
    );
    expect(message).toContain('お金がかかる');
  });
});

describe('readDeliberation', () => {
  test('読めないファイルと JSON でないファイルはエラーを返す', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'deliberation-'));
    expect(await readDeliberation(join(dir, 'missing.json'))).toMatchObject({ ok: false });
    const broken = join(dir, 'broken.json');
    await writeFile(broken, '{');
    expect(await readDeliberation(broken)).toMatchObject({ ok: false });
  });

  test('指紋は書式の違いに左右されず、中身が変われば変わる', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'deliberation-'));
    const compact = join(dir, 'compact.json');
    const pretty = join(dir, 'pretty.json');
    await writeFile(compact, JSON.stringify(valid));
    await writeFile(pretty, JSON.stringify(valid, null, 2));
    const first = await readDeliberation(compact);
    const second = await readDeliberation(pretty);
    expect(first.ok && second.ok && first.digest === second.digest).toBe(true);
    expect(first.ok && first.digest === deliberationDigest(valid)).toBe(true);
    const oneSpace = clone();
    oneSpace.problem = `${oneSpace.problem} 補足。`;
    const spaced = clone();
    spaced.problem = `  ${spaced.problem}\n\n\t補足。 `;
    spaced.precedents[0].url = `${spaced.precedents[0].url}/#top`;
    expect(deliberationDigest(spaced)).toBe(deliberationDigest(oneSpace));
    const changed = clone();
    changed.problem = `${changed.problem} 追加の制約あり。`;
    expect(deliberationDigest(changed)).not.toBe(deliberationDigest(valid));
  });
});

describe('takeDeliberationArg', () => {
  test('フラグを取り除いた残りの引数と、結論・指紋を返す', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'deliberation-'));
    const path = join(dir, 'record.json');
    await writeFile(path, JSON.stringify(valid));
    const taken = await takeDeliberationArg(['診断', '--deliberation', path, 'メモ']);
    expect(taken).toEqual({
      ok: true,
      deliberation: { outcome: 'proceed', digest: deliberationDigest(valid) },
      rest: ['診断', 'メモ'],
    });
    expect(await takeDeliberationArg(['メモ'])).toEqual({
      ok: true,
      deliberation: null,
      rest: ['メモ'],
    });
    expect(await takeDeliberationArg(['--deliberation'])).toMatchObject({ ok: false });
    expect(
      await takeDeliberationArg(['--deliberation', path, '--deliberation', path]),
    ).toMatchObject({ ok: false });
  });
});
