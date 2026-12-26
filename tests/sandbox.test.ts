// The sandbox is what makes hidden tests actually hidden. These run only where sandbox-exec exists (macOS).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../src/util/exec.ts';
import { sandboxAvailable, sandboxProfile, addSandboxDeny, workDirClash } from '../src/util/sandbox.ts';

const mk = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));
const REPO = realpathSync(resolve(fileURLToPath(new URL('..', import.meta.url))));

describe('sandboxProfile', () => {
  it('denies home, the repo, other runs, network and process inspection, then allows the work dir', () => {
    const p = sandboxProfile('/private/tmp/x');
    expect(p).toContain('(deny network*)');
    expect(p).toContain(`(deny file-read* file-write* (subpath "${realpathSync(homedir())}"))`);
    expect(p).toContain(`(deny file-read* file-write* (subpath "${REPO}"))`);
    expect(p).toContain('harnesslab-(run|grade)-');
    expect(p).toContain('(deny file-write*)');
    expect(p).toContain('(deny process-info* (target others))');
    expect(p.trim().split('\n').at(-1)).toContain('(subpath "/private/tmp/x")');
  });
  it('refuses paths that could break out of the profile string', () => {
    expect(() => sandboxProfile('/tmp/a"b')).toThrow(/not allowed/);
  });
});

describe('workDirClash', () => {
  it('allows a home folder that contains a node install (nvm)', () => {
    const home = mk('hl-home-');
    try {
      mkdirSync(join(home, '.nvm/versions/node/v22.14.0/bin'), { recursive: true });
      writeFileSync(join(home, '.nvm/versions/node/v22.14.0/bin/node'), '');
      expect(workDirClash(home, '/nonexistent-tmp')).toBeUndefined();
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it('allows the real home folder and a project folder', () => {
    expect(workDirClash(homedir())).toBeUndefined();
    expect(workDirClash(REPO)).toBeUndefined();
  });
  it('refuses a folder that contains the temp dir', () => {
    expect(workDirClash('/a', '/a/b/tmp')).toBe('/a/b/tmp');
  });
  it('refuses system folders agent commands need', () => {
    expect(workDirClash('/')).toBeDefined();
    expect(workDirClash('/usr')).toBe('/usr');
    expect(workDirClash('/System')).toBe('/System');
    expect(workDirClash('/opt', '/nonexistent-tmp')).toBe('/opt');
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
  it('cannot reach the network (curl fails at the kernel, not by a word filter)', async () => {
    const r = await runCommand('curl -sS -m 5 https://example.com', mk('harnesslab-run-'), 15_000);
    expect(r.code).not.toBe(0);
  });
  it('cannot inspect other processes (ps -E would leak environment variables)', async () => {
    const r = await runCommand('ps -E -ax', mk('harnesslab-run-'), 10_000);
    expect(r.code).not.toBe(0);
  });
});

describe.skipIf(!sandboxAvailable())('sandbox: no shared writable space (no cross-trial channel)', () => {
  it('cannot write outside its own directory (parent, /tmp, the real tmpdir)', async () => {
    const dir = mk('harnesslab-run-');
    const r = await runCommand(`echo x > ../hl-escape-$$.txt; echo x > /tmp/hl-escape-$$.txt; echo x > ${realpathSync(tmpdir())}/hl-escape-$$.txt; echo done`, dir, 10_000);
    expect(r.output.match(/Operation not permitted/g)?.length).toBe(3);
  });
  it('gets a private TMPDIR inside its own directory', async () => {
    const dir = mk('harnesslab-run-');
    const r = await runCommand('node -e "const fs=require(\'fs\'),os=require(\'os\');fs.writeFileSync(os.tmpdir()+\'/t\',\'1\');console.log(os.tmpdir())"', dir, 10_000);
    expect(r.output.trim()).toBe(join(dir, '.tmp'));
  });
  it('cannot read files other processes left in /tmp', async () => {
    const f = `/private/tmp/hl-probe-${process.pid}.txt`;
    writeFileSync(f, 'LEAKED');
    try {
      const r = await runCommand(`cat ${f}`, mk('harnesslab-run-'), 10_000);
      expect(r.output).not.toContain('LEAKED');
    } finally { rmSync(f, { force: true }); }
  });
  it('git and python still work (they write only inside the run dir)', async () => {
    const r = await runCommand('git init -q g && cd g && git -c user.email=a@b -c user.name=a commit -q --allow-empty -m x && git log --oneline | wc -l && python3 -c "print(40+2)"', mk('harnesslab-run-'), 20_000);
    expect(r.output).toMatch(/\b1\b/);
    expect(r.output).toContain('42');
  });
  it('a checkout outside $HOME is still denied (addSandboxDeny)', async () => {
    let outside: string;
    try { outside = realpathSync(mkdtempSync('/Users/Shared/hl-checkout-')); } catch { return; } // no writable spot outside home
    try {
      writeFileSync(join(outside, '.env'), 'HARNESSLAB_API_KEY=sk-outside');
      addSandboxDeny(outside);
      const r = await runCommand(`cat ${outside}/.env`, mk('harnesslab-run-'), 10_000);
      expect(r.output).not.toContain('sk-outside');
    } finally { rmSync(outside, { recursive: true, force: true }); }
  });
  it('cannot drive other apps (osascript, open, pbpaste)', async () => {
    const r = await runCommand('osascript -e "return 1"; echo rc=$?; pbpaste; echo rc=$?', mk('harnesslab-run-'), 10_000);
    expect(r.output).not.toMatch(/^1$/m);
    expect(r.output).not.toContain('rc=0');
  });
});

describe('runCommand process hygiene', () => {
  it.skipIf(process.platform !== 'darwin')('kills a setsid daemon that left the process group', async () => {
    const dir = mk('hl-exec-');
    await runCommand(`perl -MPOSIX -e 'if(fork()){exit 0} POSIX::setsid(); sleep 2; open(F,">escaped"); print F "alive"; close F'`, dir, 10_000);
    await new Promise(r => setTimeout(r, 3000));
    expect(existsSync(join(dir, 'escaped'))).toBe(false);
  });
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

describe('findStragglers safety', () => {
  it('never sweeps by working directory for a broad directory like the tmp root', async () => {
    const { findStragglers } = await import('../src/util/stragglers.ts');
    expect(await findStragglers(tmpdir(), 'HARNESSLAB_CMD=does-not-exist')).toEqual([]);
    expect(await findStragglers('/', 'HARNESSLAB_CMD=does-not-exist')).toEqual([]);
  });
});
