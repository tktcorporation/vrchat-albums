import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const here = import.meta.dir;

/** project/<dir>/ に子フックを置いたプロジェクトで、ガードを 1 回走らせて結果を返す。 */
async function runGuard(guard: string, directory: string, children: Record<string, string>) {
  const project = await mkdtemp(join(tmpdir(), 'project-post-hooks-'));
  try {
    const dir = join(project, '.claude/hooks/project', directory);
    await mkdir(dir, { recursive: true });
    for (const [name, body] of Object.entries(children)) await writeFile(join(dir, name), body);
    const child = Bun.spawn(['bun', join(here, guard)], {
      cwd: project,
      env: { ...process.env, CLAUDE_PROJECT_DIR: project },
      stdin: new Blob([JSON.stringify({ tool_input: { file_path: 'edited.md' } })]),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const out = (await new Response(child.stdout).text()).trim();
    const exitCode = await child.exited;
    return { exitCode, context: out ? JSON.parse(out).hookSpecificOutput : null };
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}

const note = (text: string) =>
  `console.log(JSON.stringify({ hookSpecificOutput: { additionalContext: ${JSON.stringify(text)} } }));`;

describe('runProjectPostHooks', () => {
  test('post-edit の子フックに入力を渡し、additionalContext を 1 個の JSON にまとめる', async () => {
    const { exitCode, context } = await runGuard('post-edit-guard.ts', 'post-edit', {
      'a.ts': [
        'const input = await Bun.stdin.json();',
        'const additionalContext = `edited: ${input.tool_input.file_path}`;',
        'console.log(JSON.stringify({ hookSpecificOutput: { additionalContext } }));',
      ].join('\n'),
      'b.sh': `read -r line\necho '{"hookSpecificOutput":{"additionalContext":"from sh"}}'`,
      'c.ts': 'console.log("not json");',
    });
    expect(exitCode).toBe(0);
    expect(context.hookEventName).toBe('PostToolUse');
    expect(context.additionalContext.split('\n\n').sort()).toEqual([
      'edited: edited.md',
      'from sh',
    ]);
  });

  test('フックのそばに置いたテストは実行しない', async () => {
    const { exitCode, context } = await runGuard('post-bash-guard.ts', 'post-bash', {
      'a.test.ts': note('from test'),
      'b.ts': note('from hook'),
    });
    expect(exitCode).toBe(0);
    expect(context.additionalContext).toBe('from hook');
  });

  test('0 以外で終わった子フックは警告として知らせる', async () => {
    const { exitCode, context } = await runGuard('post-edit-guard.ts', 'post-edit', {
      'broken.ts': 'process.exit(3);',
    });
    expect(exitCode).toBe(0);
    expect(context.additionalContext).toContain('broken.ts が終了コード 3');
  });
});
