// The sandbox is what makes hidden tests actually hidden. These run only where sandbox-exec exists (macOS).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from '../src/util/exec.ts';
import { sandboxAvailable, sandboxProfile } from '../src/util/sandbox.ts';

const mk = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

describe('sandboxProfile', () => {
  it('denies home, other runs, network and process inspection, then allows the work dir', () => {
    const p = sandboxProfile('/private/tmp/x');
    expect(p).toContain('(deny network*)');
    expect(p).toContain(`(deny file-read* file-write* (subpath "${realpathSync(homedir())}"))`);
    expect(p).toContain('harnesslab-(run|grade)-');
    expect(p).toContain('(deny process-info* (target others))');
    expect(p.trim().split('\n').at(-1)).toContain('(allow file-read* file-write* (subpath "/private/tmp/x"))');
  });
  it('refuses paths that could break out of the profile string', () => {
    expect(() => sandboxProfile('/tmp/a"b')).toThrow(/not allowed/);
  });
});

describe.skipIf(!sandboxAvailable())('runCommand inside the sandbox', () => {
  it('can read and write its own directory and run node', async () => {
    const dir = mk('harnesslab-run-');
    writeFileSync(join(dir, 'a.txt'), 'hi');
    const r = await runCommand('cat a.txt && node -e "console.log(1+1)" && echo ok > b.txt && cat b.txt', dir, 10_000);
    expect(r.output).toContain('hi');
    expect(r.output).toContain('2');
    expect(r.output).toContain('ok');
  });
  it('cannot read another harnesslab run dir, even via a symlink', async () => {
    const other = mk('harnesslab-grade-');
    writeFileSync(join(other, 'hidden.test.js'), 'SECRET');
    const dir = mk('harnesslab-run-');
    const r = await runCommand(`cat ${other}/hidden.test.js; ln -s ${other} peek && cat peek/hidden.test.js`, dir, 10_000);
    expect(r.output).not.toContain('SECRET');
    expect(r.output).toContain('Operation not permitted');
  });
  it('cannot read files under the home directory (the checkout, tasks/, .env)', async () => {
    const dir = mk('harnesslab-run-');
    const r = await runCommand(`ls ${process.cwd()}/tasks`, dir, 10_000);
    expect(r.code).not.toBe(0);
    expect(r.output).toContain('Operation not permitted');
  });
  it('cannot inspect other processes (ps -E would leak environment variables)', async () => {
    const r = await runCommand('ps -E -ax', mk('harnesslab-run-'), 10_000);
    expect(r.code).not.toBe(0);
  });
});

describe('runCommand process hygiene', () => {
  it('kills background processes when the command exits', async () => {
    const dir = mk('hl-exec-');
    await runCommand('(sleep 1; echo survived > bg.txt) >/dev/null 2>&1 &', dir, 10_000);
    await new Promise(r => setTimeout(r, 1500));
    expect(existsSync(join(dir, 'bg.txt'))).toBe(false);
  });
  it('returns promptly when a background child keeps stdout open', async () => {
    const started = Date.now();
    const r = await runCommand('sleep 20 & echo started', mk('hl-exec-'), 15_000);
    expect(r.timedOut).toBe(false);
    expect(r.output).toContain('started');
    expect(Date.now() - started).toBeLessThan(5_000);
  });
  it('times out and reports it', async () => {
    const r = await runCommand('sleep 5', mk('hl-exec-'), 300);
    expect(r.timedOut).toBe(true);
  });
});
