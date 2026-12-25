// Best-effort guard for shell commands. NOT a sandbox (see README): it blocks the obvious ways to
// cause damage, reach the network, or peek at grading files.
import { realpathSync } from 'node:fs';
import type { Decision, ToolContext } from '../../types.ts';

const DENY: Array<[RegExp, string]> = [
  [/\bsudo\b/, 'sudo is not allowed'],
  [/\b(curl|wget|ssh|scp|nc|telnet)\b/, 'network commands are not allowed'],
  [/\bgit\s+push\b/, 'git push is not allowed'],
  [/\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+(\/|~)(\s|$)/, 'recursive delete of / or ~ is not allowed'],
  [/(^|[^a-zA-Z0-9_])(hidden|solution)\//, 'grading files are off limits'],
  [/__hidden__/, 'grading files are off limits'],
];
const ALLOWED_ABS = ['/dev/null', '/dev/stdout', '/dev/stderr'];
const ALLOWED_PREFIXES = ['/tmp/', '/private/tmp/'];

function realOrSame(p: string): string { try { return realpathSync(p); } catch { return p; } }

export function checkCommand(cmd: string, ctx: ToolContext): Decision {
  for (const [re, reason] of DENY) if (re.test(cmd)) return { kind: 'deny', reason };
  if (ctx.tasksRoot && cmd.includes(ctx.tasksRoot)) return { kind: 'deny', reason: 'grading files are off limits' };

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

/** The ONLY environment a tool subprocess gets. Notably: no API keys. */
export function safeEnv(runDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { HOME: runDir, PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: process.env.LANG ?? 'en_US.UTF-8' };
  if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR;
  return env;
}
