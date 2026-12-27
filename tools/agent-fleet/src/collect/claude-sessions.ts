import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { str, time } from './claude-jobs';
import { readJson } from './fs';
import { fail, ok, type SourceResult } from './types';

export type ClaudeSession = {
  pid: number;
  // Claude 2.1.251 より前など、保存済みセッションに無い形式とも互換にする。
  procStart?: string | null;
  sessionId: string;
  kind: 'interactive' | 'bg' | 'unknown';
  name: string | null;
  status: 'busy' | 'idle' | 'unknown';
  cwd: string;
  jobId: string | null;
  startedAt: number | null;
  updatedAt: number | null;
};

export function parseClaudeSession(raw: unknown): ClaudeSession | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const sessionId = str(r.sessionId);
  const cwd = str(r.cwd);
  // pid 0 は process.kill(0, 0) が呼び出し元のプロセスグループ全体を探すため常に
  // 生存扱いになってしまう。負数・非整数もプロセス ID としてありえないので弾く。
  if (typeof r.pid !== 'number' || !Number.isInteger(r.pid) || r.pid <= 0 || !sessionId || !cwd) return null;
  const kind = r.kind === 'interactive' || r.kind === 'bg' ? r.kind : 'unknown';
  const status = r.status === 'busy' || r.status === 'idle' ? r.status : 'unknown';
  return {
    pid: r.pid,
    procStart: str(r.procStart),
    sessionId,
    kind,
    name: str(r.name),
    status,
    cwd,
    jobId: str(r.jobId),
    startedAt: time(r.startedAt),
    updatedAt: time(r.updatedAt),
  };
}

// sessions/<pid>.json はプロセス終了後も残るファイルなので、pid の生存で絞り込む。
// EPERM は「別ユーザー所有などで signal は送れないが存在はする」ケースなので生存扱いにする。
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const CLAUDE_PROGRAMS = new Set(['claude', 'claude-code']);
const SCRIPT_RUNNERS = new Set(['node', 'bun', 'deno']);
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/**
 * ネイティブ版は `.../claude/versions/<版>` を実行ファイルとして起動する。npm パッケージの bin は 2.1.200 以降が
 * `bin/claude.exe`、それより前は `cli.js` で、pnpm や Volta の global shim はそれを（`cli.js` なら node 経由で）
 * 子プロセスとして起動するので、パッケージ内のこの 2 つも Claude とする。
 */
function isClaudeExecutable(path: string): boolean {
  if (CLAUDE_PROGRAMS.has(baseName(path))) return true;
  if (/\/@anthropic-ai\/claude-code\/(?:bin\/claude\.exe|cli\.js)$/u.test(path)) return true;
  return path.includes('/claude/versions/') && /^\d+(?:\.\d+)*$/u.test(baseName(path));
}

/**
 * 区切りの確かな argv（Linux の /proc/<pid>/cmdline、macOS では `ps -o comm=` の実行ファイル 1 つ）から、
 * Claude CLI のプロセスかを判定する。実行しているプログラム（node/bun/deno 経由ならそのスクリプト）だけを見て、
 * 引数に claude があるだけのプロセスや、デスクトップアプリ（`Claude`、`Claude Helper (...)`）は含めない。
 * `ps -o command=` の 1 行は空白を含むパスと引数の境目が分からないので、語に分けて使わない。
 */
export function isClaudeArgv(argv: readonly string[]): boolean {
  const [program, script] = argv;
  if (program === undefined || program === '') return false;
  if (isClaudeExecutable(program)) return true;
  return SCRIPT_RUNNERS.has(baseName(program)) && script !== undefined && isClaudeExecutable(script);
}

function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * macOS で runtime（node など）経由の起動を見分ける。`ps -o command=` の先頭の語（runtime の argv[0]）を除いた残りは
 * 空白で引数の境目が分からないので、空白の手前で切った接頭辞のうち実在する通常ファイルを探し、それがちょうど 1 つで、
 * Claude の実行ファイルの名前のときだけ Claude とする（`--data-dir /var/lib/claude` のような引数は実在するスクリプトにならない）。
 * PATH 経由の shebang 起動ではスクリプトは絶対パスで渡るので、`/` で始まらないものは扱わない。
 */
export function isClaudeScriptCommand(
  command: string,
  isFile: (path: string) => boolean = isRegularFile,
  runtime?: string,
): boolean {
  const line = command.trim();
  // runtime が process.title を書き換えていると、1 行は `claude ...` になる
  if (CLAUDE_PROGRAMS.has(line.split(/\s/u, 1)[0] ?? '')) return true;
  // runtime の argv[0]（macOS の `ps -o comm=`）が分かれば、空白を含んでもその分だけ先頭から外す
  const rest =
    runtime !== undefined && line.startsWith(`${runtime} `)
      ? line.slice(runtime.length + 1).trimStart()
      : line.replace(/^\S+\s+/u, '');
  if (rest === line || !rest.startsWith('/')) return false;
  const scripts: string[] = [];
  for (let end = rest.indexOf(' '); ; end = rest.indexOf(' ', end + 1)) {
    const candidate = end === -1 ? rest : rest.slice(0, end);
    if (isFile(candidate)) scripts.push(candidate);
    if (end === -1) break;
  }
  return scripts.length === 1 && isClaudeExecutable(scripts[0] ?? '');
}

function psField(pid: number, field: string): string | null {
  try {
    const value = execFileSync('ps', ['-p', String(pid), '-o', `${field}=`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).replace(/\n$/u, '');
    return value === '' ? null : value;
  } catch {
    return null;
  }
}

function processArgv(pid: number): string[] | null {
  try {
    // Linux: NUL 区切りの argv をそのまま読む（空白を含むパスも崩れない）
    const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return cmdline.split('\0').filter((part, index, parts) => index < parts.length - 1 || part !== '');
  } catch {
    // /proc が無い（macOS）: 実行ファイルのパスは単独の列で取る（空白を含んでも崩れない）
    return null;
  }
}

// PID は終了後に OS が別プロセスへ再割り当てることがある。signal 0 だけでは stale な
// sessions/<pid>.json を現行セッションとして復活させてしまうので、実行中のプログラムが
// Claude CLI であることも確認する。確認できない環境は安全側（非アクティブ）に倒す。
export function isClaudeProcess(pid: number): boolean {
  if (!isProcessAlive(pid)) return false;
  const argv = processArgv(pid);
  if (argv !== null) return isClaudeArgv(argv);
  const comm = psField(pid, 'comm');
  if (comm === null) return false;
  if (isClaudeArgv([comm])) return true;
  if (!SCRIPT_RUNNERS.has(baseName(comm))) return false;
  const command = psField(pid, 'command');
  return command !== null && isClaudeScriptCommand(command, isRegularFile, comm);
}

// Claude が Linux で保存する procStart は /proc/<pid>/stat の starttime（field 22）。
// PID を別の Claude が再利用してもこの値は一致しない。macOS など procStart を保存しない
// セッションは、後方互換として CLI 名の検証だけを使う。
export function processStartForPid(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const afterCommand = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/);
    return afterCommand[19] ?? null;
  } catch {
    return null;
  }
}

export function isClaudeSessionActive(
  session: ClaudeSession,
  isClaude: (pid: number) => boolean = isClaudeProcess,
  startForPid: (pid: number) => string | null = processStartForPid,
): boolean {
  if (!isClaude(session.pid)) return false;
  return session.procStart == null || startForPid(session.pid) === session.procStart;
}

export const defaultSessionsDir = () => join(homedir(), '.claude', 'sessions');

export async function collectClaudeSessions(
  dir = defaultSessionsDir(),
  // テストや特殊なランナーではこの判定を差し替えられる。既定では PID の存在と Claude CLI
  // であることに加え、Linux では procStart も照合して PID 再利用による誤表示を防ぐ。
  isActive: (session: ClaudeSession) => boolean = isClaudeSessionActive,
): Promise<SourceResult<ClaudeSession[]>> {
  if (!existsSync(dir)) return fail('not_found', dir);
  let names: string[];
  try {
    // dir は existsSync 通過後も、通常ファイルだったり削除されている可能性がある
    // （TOCTOU）。readdirSync の例外はここで分類し、呼び出し元へは投げない。
    names = readdirSync(dir);
  } catch (e) {
    return fail('not_found', `${dir}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
  }
  const out: ClaudeSession[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const r = readJson(join(dir, name));
    // 1 セッションの json が欠損・破損していても、他の正常なセッション一覧を
    // 止めてはいけないため、そのセッションだけを飛ばして続行する。
    if (!r.ok) continue;
    const s = parseClaudeSession(r.value);
    if (!s || s.kind !== 'interactive' || !isActive(s)) continue;
    out.push(s);
  }
  return ok(out);
}
