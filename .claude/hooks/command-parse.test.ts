import { describe, expect, test } from 'bun:test';
import { gitTarget, parseCommands, worktreeAddDestination } from './command-parse.ts';

/** 1 コマンドだけの source を解析し、そのコマンドが受け取る環境変数の名前を返す。 */
function envNames(source: string): string[] {
  const result = parseCommands(source, '/work');
  if (result.kind !== 'parsed') throw new Error(`parse failed: ${source}`);
  const [command] = result.commands;
  if (!command) throw new Error(`no command: ${source}`);
  return [...command.env.keys()].sort();
}

describe('env の環境変数の扱い', () => {
  test('env -i はそれまでに積んだ環境変数を捨てる', () => {
    expect(envNames('FOO=1 env -i BAR=2 git status')).toEqual(['BAR']);
    expect(envNames('FOO=1 env --ignore-environment git status')).toEqual([]);
  });

  test('env -0 は環境変数を捨てない', () => {
    expect(envNames('FOO=1 env -0 BAR=2 git status')).toEqual(['BAR', 'FOO']);
  });
});

/** `git worktree add ...` を解析し、字面から読める作成先を返す。 */
/** `git worktree add ...` を解析し、字面から読める作成先を返す。 */
function destination(source: string): string | undefined {
  const result = parseCommands(source, '/work');
  if (result.kind !== 'parsed') throw new Error(`not parsed: ${source}`);
  const command = result.commands.find((entry) => entry.name === 'git');
  if (!command) throw new Error(`no git command: ${source}`);
  return worktreeAddDestination(gitTarget(command).args.slice(1));
}

describe('worktreeAddDestination', () => {
  test('値を取るオプションを読み飛ばして最初の位置引数を返す', () => {
    expect(destination('git worktree add -b topic .claude/worktrees/topic origin/main')).toBe(
      '.claude/worktrees/topic',
    );
    expect(destination('git worktree add -B t --lock --reason wip ../out')).toBe('../out');
    expect(
      destination("git worktree add --lock --reason 'in progress' -f .claude/worktrees/t"),
    ).toBe('.claude/worktrees/t');
    expect(destination('git worktree add --detach .claude/worktrees/d HEAD~1')).toBe(
      '.claude/worktrees/d',
    );
    expect(destination('git worktree add -- -odd')).toBe('-odd');
    expect(destination('git worktree add --lock --reas wip .claude/worktrees/t')).toBe(
      '.claude/worktrees/t',
    );
    expect(destination('git worktree add --lock --r wip .claude/worktrees/t')).toBe(
      '.claude/worktrees/t',
    );
    expect(destination('git worktree add -fb t .claude/worktrees/t')).toBe('.claude/worktrees/t');
    expect(destination('git worktree add -bweb .claude/worktrees/web HEAD')).toBe(
      '.claude/worktrees/web',
    );
    expect(destination('git worktree add -fBjob .claude/worktrees/j')).toBe('.claude/worktrees/j');
  });

  test('読めない書き方は undefined にする（呼び出し側で止める）', () => {
    expect(destination('git worktree add $DIR')).toBeUndefined();
    expect(destination('git worktree add "$DIR"')).toBeUndefined();
    expect(destination('git worktree add -b topic')).toBeUndefined();
  });
});
