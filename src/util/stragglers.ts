// Find and kill processes a command left behind after escaping its process group (setsid, double fork).
//
// Killing the process group misses a daemon that called setsid(). So after every command we also kill any
// process that still carries the command's marker in its environment, or whose working directory is inside
// the command's directory. A process that both scrubs its environment AND leaves the directory can still
// escape; full containment needs a container or a dedicated user. macOS only (BSD `ps -E`).
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { sep } from 'node:path';

const run = (file: string, args: string[]) => new Promise<string>(res => {
  execFile(file, args, { maxBuffer: 32 * 1024 * 1024 }, (_e, stdout) => res(String(stdout ?? '')));
});

export async function findStragglers(workDir: string, marker: string): Promise<number[]> {
  if (process.platform !== 'darwin') return [];
  let root = workDir;
  try { root = realpathSync(workDir); } catch { /* already gone */ }
  const pids = new Set<number>();

  // 1. Environment marker (ps -E appends each process's environment to its command line).
  const ps = await run('/bin/ps', ['-axww', '-E', '-o', 'pid=,command=']);
  for (const line of ps.split('\n')) {
    if (line.includes(marker)) {
      const pid = Number(line.trim().split(/\s+/, 1)[0]);
      if (pid) pids.add(pid);
    }
  }

  // 2. Working directory inside the work dir. Never for a broad directory (/, $HOME, the tmp roots):
  //    that would kill unrelated processes, including other runs.
  const broad = ['/', homedir(), tmpdir(), '/tmp', '/private/tmp', '/private/var/tmp'].map(p => { try { return realpathSync(p); } catch { return p; } });
  if (broad.includes(root)) { pids.delete(process.pid); return [...pids]; }
  const lsof = await run('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-Fpn', '-u', String(process.getuid?.() ?? '')]);
  let current = 0;
  for (const line of lsof.split('\n')) {
    if (line.startsWith('p')) current = Number(line.slice(1));
    else if (line.startsWith('n') && current) {
      const cwd = line.slice(1);
      if (cwd === root || cwd.startsWith(root + sep)) pids.add(current);
    }
  }

  pids.delete(process.pid);
  return [...pids];
}

export async function killStragglers(workDir: string, marker: string): Promise<number> {
  const pids = await findStragglers(workDir, marker);
  for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  return pids.length;
}
