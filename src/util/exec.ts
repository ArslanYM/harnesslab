// Run a shell command sandboxed, with the safe env, an output cap and a hard timeout.
// Every agent-reachable command goes through here: the bash tool, visible tests, and grading.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { safeEnv } from '../agent/tools/bash-guard.ts';
import { sandboxedBash } from './sandbox.ts';
import { killStragglers } from './stragglers.ts';

export interface CommandResult { code: number | null; output: string; timedOut: boolean }

const MAX_BUFFER = 200_000;

export function runCommand(cmd: string, cwd: string, timeoutMs: number): Promise<CommandResult> {
  return new Promise(resolve => {
    const { file, args } = sandboxedBash(cmd, cwd);
    // A private TMPDIR inside the work dir: the sandbox forbids writing anywhere else.
    try { mkdirSync(join(cwd, '.tmp'), { recursive: true }); } catch { /* cwd missing: spawn reports it */ }
    // A per-command marker in the environment, so processes that escape the process group can still be found.
    const marker = `HARNESSLAB_CMD=${randomBytes(8).toString('hex')}`;
    const env = { ...safeEnv(cwd), HARNESSLAB_CMD: marker.split('=')[1] };
    // detached → own process group, so we can kill the command AND everything it started.
    const child = spawn(file, args, { cwd, env, detached: true });
    let output = '';
    let settled = false;
    const killGroup = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const finish = (r: CommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup(); // also on normal exit: no background process outlives its command
      // …including daemons that left the group (setsid): find them by marker or working directory.
      killStragglers(cwd, marker).catch(() => 0).finally(() => resolve(r));
    };
    const onData = (d: Buffer) => { output += d.toString(); if (output.length > MAX_BUFFER) output = output.slice(0, MAX_BUFFER / 2) + output.slice(-MAX_BUFFER / 2); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => {
      killGroup();
      // A child that escaped the group could hold the pipes open forever; don't wait for 'close'.
      child.stdout.destroy();
      child.stderr.destroy();
      finish({ code: null, output, timedOut: true });
    }, timeoutMs);
    child.on('close', code => finish({ code, output, timedOut: false }));
    // If bash exited but a background child still holds stdout ('close' never comes), give output a moment, then stop.
    child.on('exit', code => { setTimeout(() => finish({ code, output, timedOut: false }), 300); });
    child.on('error', e => finish({ code: null, output: e.message, timedOut: false }));
  });
}
