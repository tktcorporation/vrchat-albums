#!/usr/bin/env bun
/**
 * PreToolUse(Write|Edit): 常時読み込むエージェント向けの文章（CLAUDE.md・.claude/CLAUDE.md・AGENTS.md・
 * `paths:` 無しの .claude/rules/*.md）に文章を足す前に、静的検査やフックにできないかを問う。
 *
 * 文章のルールは増えるほど守られにくくなり、文脈も圧迫する。足す瞬間に問わないと、
 * 仕組み化を検討する機会が無いまま文章が積み上がる。優先順と判断基準は
 * .claude/rules/rule-enforcement-ladder.md（ルールを編集するときだけ読み込まれる）。
 *
 * - 常時読み込む文章が一定量以上増え、`<!-- enforcement: ... -->` の宣言が増えていなければ止める。
 *   宣言は「1・2 にできない理由」を残すためのもので、書けば通る
 * - 増えた量は空白を除いた文字数の差で測る。言い回しの修正・節の移動・折り返しの変更は増えないので止めない。
 *   `paths:` 付きのルールから `paths:` を外すと、本文の全体が常時読み込みになるので、全体を増えた量に数える
 * - 場面で読み込まれる指示（`paths:` 付きのルール、skill）を新しく作るときは止めず、
 *   静的検査にできないかの問いだけを文脈に添える。CLAUDE.md・AGENTS.md を新しく作るとき（/init 等）も
 *   プロジェクトの説明が中心なので止めず、同じ問いを添える
 * - 増えた量はファイルごと・呼び出しごとに測る。CLAUDE.md から `paths:` 無しのルールへ文章を移すと、
 *   新しいルールの側は追記として数える（宣言を書けば通る）
 *
 * 編集後の内容をツールの入力から組み立てられないとき（Codex の apply_patch はファイル名だけが渡る等）は
 * 何もしない。止めるのは入力から変更を確定できる書き込み（content）と置換（old_string/new_string、edits）だけ。
 * 想定外の入力や git・ファイルシステムの失敗では止めずに終わる（このフックの役目は問いかけで、編集の妨げではない）。
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { readInput, workingTree } from './hook-utils.ts';

/** これ以下の増加は言い回しの修正とみなす（空白を除いた文字数）。 */
const MIN_ADDED_CHARS = 80;
/** `<!-- enforcement: 3（理由） -->`。1・2 にできない理由を残す宣言なので、3 の宣言だけを数える。 */
const DECLARATION = /<!--\s*enforcement:\s*3[^\n]*?-->/gu;
const LADDER = '.claude/rules/rule-enforcement-ladder.md';

const input = await readInput();
const toolInput = input?.tool_input;
const supplied = toolInput?.file_path ?? toolInput?.path;
if (!input || !toolInput || typeof supplied !== 'string') process.exit(0);
// 対象は Markdown だけ。それ以外の編集では git を起動しない
if (!supplied.endsWith('.md')) process.exit(0);
const base = typeof input.cwd === 'string' ? input.cwd : process.cwd();

/**
 * 編集するファイルの実パスと、それを含む作業ツリー。worktree の中のファイルを別のチェックアウトから
 * 編集しても正しく辿る。git は symlink を解決した実パスを返すので、ファイルの側も実パスにそろえる。
 */
async function locate(path: string): Promise<{ absolute: string; tree: string }> {
  let directory = dirname(path);
  const rest: string[] = [basename(path)];
  while (!existsSync(directory) && dirname(directory) !== directory) {
    rest.unshift(basename(directory));
    directory = dirname(directory);
  }
  const real = realpathSync(directory);
  const result = Bun.spawnSync(['git', '-C', real, 'rev-parse', '--show-toplevel']);
  const top = result.exitCode === 0 ? result.stdout.toString().trim() : '';
  return { absolute: join(real, ...rest), tree: top || (await workingTree(input)) };
}

let located: { absolute: string; tree: string };
try {
  located = await locate(resolve(base, supplied));
} catch {
  process.exit(0);
}
const { absolute, tree } = located;
const file = relative(tree, absolute).replaceAll('\\', '/');
if (file.startsWith('..')) process.exit(0);

const isRuleFile = /^\.claude\/rules\/.+\.md$/u.test(file);
const isRootInstruction = /^(?:CLAUDE\.md|AGENTS\.md|\.claude\/CLAUDE\.md)$/u.test(file);
const isSkill = /^\.claude\/skills\/[^/]+\/SKILL\.md$/u.test(file);
if (!isRuleFile && !isRootInstruction && !isSkill) process.exit(0);

const existed = existsSync(absolute);
const current = existed ? readFileSync(absolute, 'utf8') : '';
const text = (key: string): string => {
  const value = toolInput[key];
  return typeof value === 'string' ? value : '';
};
const visible = (value: string): number => value.replace(/\s/gu, '').length;

/** 先頭の frontmatter に `paths:` があるか。本文中の `---` の例は frontmatter に数えない。 */
function pathScoped(content: string): boolean {
  const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(content);
  return frontmatter !== null && /^paths:/mu.test(frontmatter[1] ?? '');
}

type Edit = { old_string: string; new_string: string; replace_all?: unknown };

/** 編集後の内容と増えた文字数。入力から変更を確定できなければ null。 */
function proposed(): { after: string; growth: number } | null {
  // 関数宣言の中では、冒頭の toolInput の絞り込みが型の上で引き継がれないため
  if (!toolInput) return null;
  if (typeof toolInput.content === 'string') {
    const after = toolInput.content;
    return { after, growth: visible(after) - visible(current) };
  }
  const edits: Edit[] = Array.isArray(toolInput.edits)
    ? toolInput.edits.filter(
        (edit): edit is Edit =>
          typeof edit === 'object' &&
          edit !== null &&
          typeof edit.old_string === 'string' &&
          typeof edit.new_string === 'string',
      )
    : typeof toolInput.new_string === 'string'
      ? [{ old_string: text('old_string'), new_string: text('new_string') }]
      : [];
  if (edits.length === 0) return null;
  let after = current;
  let growth = 0;
  const replaceAll = toolInput.replace_all === true;
  for (const edit of edits) {
    // 置換文字列の `$&` などを特殊扱いさせないよう、関数で渡す。replace_all は出現の数だけ数える
    const count = edit.old_string === '' ? 1 : after.split(edit.old_string).length - 1;
    if (count === 0) {
      // 引用符や改行コードの違いをツールが吸収して一致させることがある。見つからなくても 1 回分の変更として数える
      after += `\n${edit.new_string}`;
      growth += visible(edit.new_string) - visible(edit.old_string);
      continue;
    }
    const times = replaceAll || edit.replace_all === true ? count : 1;
    after =
      times > 1
        ? after.split(edit.old_string).join(edit.new_string)
        : after.replace(edit.old_string, () => edit.new_string);
    growth += times * (visible(edit.new_string) - visible(edit.old_string));
  }
  return { after, growth };
}

const change = proposed();
if (!change) process.exit(0);
const afterScoped = pathScoped(change.after);

if (isSkill || (isRuleFile && afterScoped) || (isRootInstruction && !existed)) {
  if (existed) process.exit(0);
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: `${isRootInstruction ? '常時読み込まれる文章' : '場面で読み込まれる指示'}を新しく作る: ${file}。このうち違反を機械的に判定できる部分は、静的検査（リンター・テスト・CI・フック）で落とす方が確実に守られる（${LADDER}）。`,
      },
    }),
  );
  process.exit(0);
}

const unscoped = isRuleFile && existed && pathScoped(current);
const growth = unscoped ? visible(change.after) : change.growth;
// 宣言は今回の変更で増えたかで見る。既にある宣言と同じ文面を足しても、足したことになる
const declarations = (value: string): number => value.match(DECLARATION)?.length ?? 0;
if (growth <= MIN_ADDED_CHARS || declarations(change.after) > declarations(current))
  process.exit(0);

console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: [
        `${file} は常時読み込まれるエージェント向けの文章で、ここへの追記は全作業の文脈に乗る${unscoped ? '（`paths:` を外すと本文の全体が常時読み込みになる）' : ''}。`,
        `足す前に、次の順で仕組みにできないかを検討する（詳細 ${LADDER}）。`,
        '1. 静的検査: リンター・ast-grep・テスト・CI・フックで違反を機械的に判定できるか',
        '2. 場面で呼ばれる指示: フックの拒否理由、skill、`paths:` 付きのルールなど、必要な場面だけで読み込めるか',
        '3. 常時読み込む文章: 1・2 ができないときだけ',
        '3 を選ぶ場合は、足す文章のそばに `<!-- enforcement: 3（1・2 にできない理由） -->` を書いて書き直すと通る。',
      ].join('\n'),
    },
  }),
);
