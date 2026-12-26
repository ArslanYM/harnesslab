// OS-level isolation for every command the agent (or its code) runs.
//
// A text denylist can't stop `cd ../../..`, symlinks or quote-splitting. The kernel can. On macOS we wrap
// commands in `sandbox-exec` with a profile that:
//   - denies network access
//   - denies reading/writing your home directory, the harnesslab package (tasks/) and, via addSandboxDeny, the
//     directory harnesslab was started from (.env, runs/)
//   - denies other harnesslab run/grade directories (no peeking at another trial or at hidden tests)
//   - denies ALL writes, and reading the contents of /tmp and the system tmpdir: no shared space where one
//     trial (or agent code running during grading) could leave something for another to find
//   - denies inspecting other processes (`ps -E` would show environment variables)
//   - denies the clipboard and driving other apps (osascript, open, Apple Events)
//   - then allows the node install (read) and the command's own directory (read/write)
// Later rules win in a sandbox profile, so the allows carve holes in the denies. The final allow lists the
// specific read operations explicitly: a wildcard allow does not override a more specific earlier deny.
// Elsewhere (Linux), there's no sandbox yet: callers get `available: false` and must warn.
import { existsSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, sep } from 'node:path';
import { PACKAGE_ROOT } from './paths.ts';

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
const reEscape = (p: string) => p.replace(/[.*+?^${}()|[\]\\/#"]/g, '\\$&');

/** The harnesslab checkout or installed package this code runs from: holds tasks/ (hidden tests, solutions). */
const REPO_ROOT = PACKAGE_ROOT;
const extraDenies = new Set<string>();

/** Deny another directory to every sandboxed command (e.g. a tasks dir outside the checkout). */
export function addSandboxDeny(dir: string): void {
  extraDenies.add(real(dir));
}

/** The node install prefix (…/bin/node → …), so `node` and its libs stay readable even under $HOME (nvm). */
export function nodePrefix(): string {
  return dirname(dirname(real(process.execPath)));
}

const within = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
/** System folders agent commands need (bash, coreutils, dyld, frameworks, homebrew). */
const SYSTEM_PATHS = ['/', '/usr', '/bin', '/System', '/Library', '/private', '/opt', '/var'];

/**
 * The folder harnesslab runs from is denied to agent commands. If it contains the temp dir (where run directories
 * live) or a system folder, that deny would break every command. Returns the path it would hide, if any.
 * The node install is not checked: its allow rule comes after the denies, so it stays readable (nvm under $HOME).
 */
export function workDirClash(workDir: string, tmp: string = real(tmpdir())): string | undefined {
  const work = real(workDir);
  return [tmp, ...SYSTEM_PATHS.map(real)].find(p => within(p, work));
}

/** Apps a command must not launch: they talk to the desktop session outside the sandbox. */
const BLOCKED_EXECS = ['/usr/bin/osascript', '/usr/bin/open', '/usr/bin/pbcopy', '/usr/bin/pbpaste', '/usr/bin/automator', '/usr/bin/shortcuts'];

export function sandboxProfile(workDir: string): string {
  const tmp = real(tmpdir());
  const denied = [...new Set([real(homedir()), REPO_ROOT, ...extraDenies])];
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    ...denied.map(d => `(deny file-read* file-write* (subpath ${lit(d)}))`),
    '(deny file-read* file-write* (regex #"/harnesslab-(run|grade)-"))',
    '(deny file-write*)',
    // Contents only: the directories themselves stay listable, because getcwd() walks up through them.
    `(deny file-read-data (regex #"^/private/tmp/.") (regex #"^/private/var/tmp/.") (regex #"^${reEscape(tmp)}/."))`,
    '(deny process-info* (target others))',
    '(deny mach-lookup (global-name-regex #"pasteboard") (global-name-regex #"appleevents"))',
    '(deny appleevent-send)',
    '(deny lsopen)',
    `(deny process-exec ${BLOCKED_EXECS.map(p => `(literal ${lit(p)})`).join(' ')})`,
    `(allow file-read-data file-read-metadata file-read* process-exec file-map-executable (subpath ${lit(nodePrefix())}))`,
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/stdout") (literal "/dev/stderr") (regex #"^/dev/fd/"))',
    `(allow file-read-data file-read-metadata file-read* file-write* (subpath ${lit(real(workDir))}))`,
  ].join('\n');
}

/** argv for running `bash -c cmd` inside the sandbox (or bare, if no sandbox is available). */
export function sandboxedBash(cmd: string, workDir: string): { file: string; args: string[] } {
  if (!sandboxAvailable()) return { file: 'bash', args: ['-c', cmd] };
  return { file: SANDBOX_EXEC, args: ['-p', sandboxProfile(workDir), 'bash', '-c', cmd] };
}
