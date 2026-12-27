/**
 * PostToolUse の後に、このリポジトリ専用のフック（.claude/hooks/project/<dir>/*.{ts,sh}）を全部走らせ、
 * 返ってきた additionalContext を 1 個の JSON にまとめて出す。post-bash-guard.ts と post-edit-guard.ts が使う。
 *
 * PostToolUse は実行後の通知専用（block できない）なので、pre-bash-guard.ts のように最初の非ゼロ終了で
 * 打ち切らない。子が複数とも additionalContext を返すと JSON が連結されて壊れるため、ここで集約する。
 * 子の契約:
 * - 標準入力にフックの入力（ツールの入力・cwd 等）がそのまま渡る
 * - 標準出力に `hookSpecificOutput.additionalContext` を持つ JSON を 1 個だけ書くか、何も書かない。それ以外の出力は無視する
 * - 子の cwd はプロジェクトディレクトリ（CLAUDE_PROJECT_DIR）で、編集中の worktree とは限らない。
 *   対象のファイルや作業ツリーは入力の file_path・cwd から解く
 * - 0 以外で終わった子は、その旨を警告として additionalContext に添える（壊れた子に気づけるように）
 */
import { Glob } from 'bun';
import { join } from 'node:path';
import { projectDirectory } from './hook-utils.ts';

export async function runProjectPostHooks(directory: string): Promise<void> {
  const text = await Bun.stdin.text();
  const root = await projectDirectory();
  const notes: string[] = [];
  // `.claude/` 配下を辿るため dot: true が必要（Bun 1.2 系の Glob は既定で dotdir をスキップする）
  for await (const path of new Glob(`.claude/hooks/project/${directory}/*.{ts,sh}`).scan({
    cwd: root,
    dot: true,
  })) {
    // フックのそばに置くテストと、dot: true で拾ってしまう隠しファイル（macOS の ._* など）は実行しない
    if (/\.test\.ts$/u.test(path) || /(^|\/)\.[^/]*$/u.test(path)) continue;
    const child = Bun.spawn([path.endsWith('.sh') ? 'bash' : 'bun', join(root, path)], {
      cwd: root,
      env: process.env,
      stdin: new Blob([text]),
      stdout: 'pipe',
      stderr: 'inherit',
    });
    const out = (await new Response(child.stdout).text()).trim();
    const status = await child.exited;
    if (status !== 0) notes.push(`WARNING: ${path} が終了コード ${status} で終わりました`);
    if (!out) continue;
    try {
      const context = JSON.parse(out)?.hookSpecificOutput?.additionalContext;
      if (typeof context === 'string' && context) notes.push(context);
    } catch {
      // 契約外の出力は無視する
    }
  }
  if (notes.length > 0)
    console.log(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: notes.join('\n\n') },
      }),
    );
}
