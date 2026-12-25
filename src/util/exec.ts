// Run a shell command with a hard timeout (kills the whole process group) and the safe env.
import { spawn } from 'node:child_process';
import { safeEnv } from '../agent/tools/bash-guard.ts';

export interface CommandResult { code: number | null; output: string; timedOut: boolean }

export function runCommand(cmd: string, cwd: string, timeoutMs: number): Promise<CommandResult> {
  return new Promise(resolve => {
    const child = spawn('bash', ['-c', cmd], { cwd, env: safeEnv(cwd), detached: true });
    let output = '';
    let timedOut = false;
    const onData = (d: Buffer) => { output += d.toString(); if (output.length > 200_000) output = output.slice(-200_000); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* gone */ } }, timeoutMs);
    child.on('close', code => { clearTimeout(timer); resolve({ code, output, timedOut }); });
    child.on('error', e => { clearTimeout(timer); resolve({ code: null, output: e.message, timedOut: false }); });
  });
}
