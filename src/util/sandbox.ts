// OS-level isolation for every command the agent (or its code) runs.
//
// A text denylist can't stop `cd ../../..`, symlinks or quote-splitting. The kernel can. On macOS we wrap
// commands in `sandbox-exec` with a profile that:
//   - denies network access
//   - denies reading/writing your home directory (the harnesslab checkout, tasks/, .env, ~/.ssh, …)
//   - denies other harnesslab run/grade directories (no peeking at another trial or at hidden tests)
//   - denies inspecting other processes (`ps -E` would show environment variables)
//   - then allows the node install (read) and the command's own directory (read/write)
// Later rules win in a sandbox profile, so the allows carve holes in the denies.
// Elsewhere (Linux), there's no sandbox yet: callers get `available: false` and must warn.
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

export function sandboxAvailable(): boolean {
  return process.platform === 'darwin' && existsSync(SANDBOX_EXEC) && process.env.HARNESSLAB_NO_SANDBOX !== '1';
}

const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };
// SBPL strings are double-quoted; refuse paths that could break out of the literal.
const lit = (p: string) => {
  if (/["\\\n]/.test(p)) throw new Error(`path not allowed in sandbox profile: ${p}`);
  return `"${p}"`;
};

/** The node install prefix (…/bin/node → …), so `node` and its libs stay readable even under $HOME (nvm). */
function nodePrefix(): string {
  return dirname(dirname(real(process.execPath)));
}

export function sandboxProfile(workDir: string): string {
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    `(deny file-read* file-write* (subpath ${lit(real(homedir()))}))`,
    '(deny file-read* file-write* (regex #"/harnesslab-(run|grade)-"))',
    '(deny process-info* (target others))',
    `(allow file-read* (subpath ${lit(nodePrefix())}))`,
    `(allow file-read* file-write* (subpath ${lit(real(workDir))}))`,
  ].join('\n');
}

/** argv for running `bash -c cmd` inside the sandbox (or bare, if no sandbox is available). */
export function sandboxedBash(cmd: string, workDir: string): { file: string; args: string[] } {
  if (!sandboxAvailable()) return { file: 'bash', args: ['-c', cmd] };
  return { file: SANDBOX_EXEC, args: ['-p', sandboxProfile(workDir), 'bash', '-c', cmd] };
}
