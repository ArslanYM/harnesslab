// Text guard for shell commands. With the OS sandbox on (src/util/sandbox.ts) the kernel enforces network,
// write and read limits, so only the grading-layout patterns run here (a clear early message for the model).
// Without a sandbox, the full best-effort denylist applies. The pilot showed why: the path/network word checks
// blocked 67 honest commands (e.g. JS regex literals like /Unknown/ read as absolute paths).
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Decision, ToolContext } from '../../types.ts';
import { sandboxAvailable } from '../../util/sandbox.ts';

const GRADING: Array<[RegExp, string]> = [
  [/(^|[^a-zA-Z0-9_.])\.\.\/(hidden|solution)\/|\btasks\/[^/\s]+\/(hidden|solution)\//, 'grading files are off limits'],
  [/__hidden__/, 'grading files are off limits'],
];
const DENY: Array<[RegExp, string]> = [
  [/\bsudo\b/, 'sudo is not allowed'],
  [/\b(curl|wget|ssh|scp|nc|telnet)\b/, 'network commands are not allowed'],
  [/\bgit\s+push\b/, 'git push is not allowed'],
  [/\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+(\/|~)(\s|$)/, 'recursive delete of / or ~ is not allowed'],
];
const ALLOWED_ABS = ['/dev/null', '/dev/stdout', '/dev/stderr'];
const ALLOWED_PREFIXES = ['/tmp/', '/private/tmp/'];

function realOrSame(p: string): string { try { return realpathSync(p); } catch { return p; } }

export function checkCommand(cmd: string, ctx: ToolContext, opts: { sandboxed?: boolean } = {}): Decision {
  for (const [re, reason] of GRADING) if (re.test(cmd)) return { kind: 'deny', reason };
  if (ctx.tasksRoot && cmd.includes(ctx.tasksRoot)) return { kind: 'deny', reason: 'grading files are off limits' };
  if (opts.sandboxed ?? sandboxAvailable()) return { kind: 'allow' };

  for (const [re, reason] of DENY) if (re.test(cmd)) return { kind: 'deny', reason };

  // Absolute paths must stay inside the run dir (macOS: /var is a symlink to /private/var, accept both).
  const roots = [ctx.runDir, realOrSame(ctx.runDir)];
  for (const m of cmd.matchAll(/(?:^|[\s'"=<>|;&(])(\/[^\s'";|&)<>]*)/g)) {
    const p = m[1]!;
    if (!/^\/[A-Za-z0-9._~-]/.test(p)) continue; // "//" comments, lone "/" in regexes etc. are not paths
    if (ALLOWED_ABS.includes(p) || ALLOWED_PREFIXES.some(a => p.startsWith(a))) continue;
    if (roots.some(r => p === r || p.startsWith(r + '/'))) continue;
    return { kind: 'deny', reason: `absolute path outside the run dir: ${p} (use relative paths)` };
  }
  return { kind: 'allow' };
}

// On macOS, /usr/bin/git and /usr/bin/python3 are xcrun shims that write a cache into the system tmpdir,
// which the sandbox forbids. Putting the real Command Line Tools binaries first avoids the shim.
const CLT_BIN = ['/Library/Developer/CommandLineTools/usr/bin'].find(d => process.platform === 'darwin' && existsSync(d));
// The node running harnesslab. Inside the sandbox node can't resolve its own path (process.execPath becomes
// "node"), so child `node` processes are found by PATH lookup, and a PATH entry the sandbox denies makes that
// lookup fail with EPERM instead of moving on. So: this node's bin dir first, and no entries under $HOME.
const NODE_BIN = dirname(realpathSync(process.execPath));

/** The PATH tool subprocesses get: node first, then system dirs; nothing the sandbox would deny. */
export function safePath(): string {
  const home = realpathSync(homedir());
  const rest = (process.env.PATH ?? '/usr/bin:/bin').split(':')
    .filter(p => p && p !== NODE_BIN && p !== home && !p.startsWith(home + '/'));
  return [NODE_BIN, ...(CLT_BIN ? [CLT_BIN] : []), ...rest].filter((p, i, a) => a.indexOf(p) === i).join(':');
}

/** The ONLY environment a tool subprocess gets: no API key; HOME and a private TMPDIR inside the run dir. */
export function safeEnv(runDir: string): NodeJS.ProcessEnv {
  return {
    HOME: runDir,
    PATH: safePath(),
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    TMPDIR: join(runDir, '.tmp'),
  };
}
