import { expect, test } from 'bun:test';
import { realpathSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LONG = 'エージェントはすべての変更でこの手順を守る。'.repeat(6);

async function run(
  toolInput: Record<string, unknown>,
  files: Record<string, string> = {},
  overrides: Record<string, unknown> = {},
) {
  // macOS の tmpdir は symlink 越しなので、git が返す実パスとそろえる
  const cwd = realpathSync(await mkdtemp(join(tmpdir(), 'rule-authoring-')));
  try {
    expect(Bun.spawnSync(['git', 'init', '-q'], { cwd }).exitCode).toBe(0);
    for (const [path, content] of Object.entries(files)) {
      await mkdir(join(cwd, path, '..'), { recursive: true });
      await writeFile(join(cwd, path), content);
    }
    const child = Bun.spawn(['bun', join(import.meta.dir, 'rule-authoring-guard.ts')], {
      cwd,
      stdin: new Blob([
        JSON.stringify({ cwd, tool_name: 'Edit', tool_input: toolInput, ...overrides }),
      ]),
      stdout: 'pipe',
    });
    const stdout = await new Response(child.stdout).text();
    expect(await child.exited).toBe(0);
    return stdout.trim() ? JSON.parse(stdout).hookSpecificOutput : null;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test('常時読み込むファイルへの宣言無しの追記を止める', async () => {
  const output = await run(
    { file_path: 'CLAUDE.md', old_string: '# a', new_string: `# a\n${LONG}` },
    { 'CLAUDE.md': '# a\n' },
  );
  expect(output?.permissionDecision).toBe('deny');
  expect(output?.permissionDecisionReason).toContain('enforcement');
});

test('宣言があれば通す', async () => {
  const output = await run(
    {
      file_path: 'CLAUDE.md',
      old_string: '# a',
      new_string: `# a\n<!-- enforcement: 3（どの作業にも関わる） -->\n${LONG}`,
    },
    { 'CLAUDE.md': '# a\n' },
  );
  expect(output).toBeNull();
});

test('ファイルに既にある宣言と同じ文面を足しても宣言として数える', async () => {
  const declaration = '<!-- enforcement: 3（どの作業にも関わる） -->';
  const before = `# a\n${declaration}\n短い\n`;
  const output = await run(
    { file_path: 'CLAUDE.md', content: `${before}${declaration}\n${LONG}\n` },
    { 'CLAUDE.md': before },
  );
  expect(output).toBeNull();
});

test('replace_all は置き換える数だけ増えた量に数える', async () => {
  const before = Array.from({ length: 10 }, (_, index) => `- 項目X ${index}`).join('\n');
  const output = await run(
    {
      file_path: 'CLAUDE.md',
      old_string: '項目X',
      new_string: '項目X は必ず先にテストを書いてから実装する',
      replace_all: true,
    },
    { 'CLAUDE.md': before },
  );
  expect(output?.permissionDecision).toBe('deny');
});

test('old_string が文字どおりには見つからなくても、追記の量を数える', async () => {
  const output = await run(
    { file_path: 'CLAUDE.md', old_string: '“a”', new_string: `“a”\n${LONG}` },
    { 'CLAUDE.md': '"a"\n' },
  );
  expect(output?.permissionDecision).toBe('deny');
});

test('言い回しの修正は止めない', async () => {
  const output = await run(
    { file_path: 'AGENTS.md', old_string: '守る', new_string: '必ず守る' },
    { 'AGENTS.md': '守る\n' },
  );
  expect(output).toBeNull();
});

test('長い 1 行の段落の言い回しを直すだけなら止めない', async () => {
  const output = await run(
    { file_path: 'CLAUDE.md', old_string: LONG, new_string: LONG.replace('手順', '手続き') },
    { 'CLAUDE.md': `${LONG}\n` },
  );
  expect(output).toBeNull();
});

test('節の移動や折り返しの変更は増えないので止めない', async () => {
  const before = `# a\n${LONG}\n# b\nb\n`;
  const output = await run(
    { file_path: 'CLAUDE.md', content: `# b\nb\n# a\n${LONG.replaceAll('。', '。\n')}\n` },
    { 'CLAUDE.md': before },
  );
  expect(output).toBeNull();
});

test('paths: を外すと本文の全体を常時読み込みへの追記として止める', async () => {
  const scoped = `---\npaths:\n  - 'src/**'\n---\n# r\n${LONG}\n`;
  const output = await run(
    {
      file_path: '.claude/rules/r.md',
      old_string: "---\npaths:\n  - 'src/**'\n---\n",
      new_string: '',
    },
    { '.claude/rules/r.md': scoped },
  );
  expect(output?.permissionDecision).toBe('deny');
});

test('CRLF の frontmatter も paths: 付きとして扱い、本文中の --- の例は frontmatter に数えない', async () => {
  const crlf = await run({
    file_path: '.claude/rules/new.md',
    content: `---\r\npaths:\r\n  - 'src/**'\r\n---\r\n${LONG}`,
  });
  expect(crlf?.permissionDecision).toBeUndefined();
  expect(crlf?.additionalContext).toContain('静的検査');
  const fake = await run({
    file_path: '.claude/rules/new.md',
    content: `# new\n${LONG}\n\n\`\`\`\n---\npaths:\n---\n\`\`\`\n`,
  });
  expect(fake?.permissionDecision).toBe('deny');
});

test('変更の中身が入力に無い（apply_patch のファイル名だけ等）ときは何もしない', async () => {
  expect(await run({ file_path: 'CLAUDE.md' }, { 'CLAUDE.md': '# a\n' })).toBeNull();
});

test('paths: 無しのルールを新しく作るのは止める', async () => {
  const output = await run({ file_path: '.claude/rules/new.md', content: `# new\n${LONG}` });
  expect(output?.permissionDecision).toBe('deny');
});

test('paths: 付きのルールや skill を新しく作るときは止めずに問いを添える', async () => {
  const rule = await run({
    file_path: '.claude/rules/new.md',
    content: `---\npaths:\n  - 'src/**'\n---\n# new\n${LONG}`,
  });
  expect(rule?.permissionDecision).toBeUndefined();
  expect(rule?.additionalContext).toContain('静的検査');
  const skill = await run({ file_path: '.claude/skills/new/SKILL.md', content: LONG });
  expect(skill?.additionalContext).toContain('静的検査');
});

test('対象外のファイルは何もしない', async () => {
  expect(await run({ file_path: 'README.md', content: LONG })).toBeNull();
});

test('宣言として数えるのは enforcement: 3 の閉じたコメントだけ', async () => {
  for (const declaration of ['<!-- enforcement: 1 -->', '<!-- enforcement: 3']) {
    const output = await run(
      { file_path: 'CLAUDE.md', old_string: '# a', new_string: `# a\n${declaration}\n${LONG}` },
      { 'CLAUDE.md': '# a\n' },
    );
    expect(output?.permissionDecision).toBe('deny');
  }
});

test('edits（複数の置換）は置換ごとの増えた量を合計する', async () => {
  const output = await run(
    {
      file_path: 'CLAUDE.md',
      edits: [
        { old_string: '# a', new_string: `# a\n${LONG.slice(0, 50)}` },
        { old_string: '# b', new_string: `# b\n${LONG.slice(0, 50)}` },
      ],
    },
    { 'CLAUDE.md': '# a\n# b\n' },
  );
  expect(output?.permissionDecision).toBe('deny');
});

test('CLAUDE.md を新しく作るとき（/init 等）は止めずに問いを添える', async () => {
  const output = await run({ file_path: 'CLAUDE.md', content: `# project\n${LONG}` });
  expect(output?.permissionDecision).toBeUndefined();
  expect(output?.additionalContext).toContain('常時読み込まれる文章');
});

test('BOM 付きの frontmatter も paths: 付きとして扱う', async () => {
  const scoped = `\uFEFF---\npaths:\n  - 'src/**'\n---\n# r\n`;
  const output = await run(
    { file_path: '.claude/rules/r.md', old_string: '# r', new_string: `# r\n${LONG}` },
    { '.claude/rules/r.md': scoped },
  );
  expect(output).toBeNull();
});

test('cwd が文字列でないときは、プロセスの現在地から辿って判定する（落ちない）', async () => {
  const output = await run(
    { file_path: 'CLAUDE.md', old_string: '# a', new_string: `# a\n${LONG}` },
    { 'CLAUDE.md': '# a\n' },
    { cwd: 42 },
  );
  expect(output?.permissionDecision).toBe('deny');
});
