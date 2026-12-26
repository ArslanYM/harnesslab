import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveInside } from '../src/agent/tools/paths.ts';
import { checkCommand, safeEnv } from '../src/agent/tools/bash-guard.ts';
import { toolsFor, OUTPUT_CAP, setBashTimeoutForTests } from '../src/agent/tools/index.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';
import type { Tool, ToolContext } from '../src/types.ts';

const cfg = (name: string) => DEFAULT_CONFIGS.find(c => c.name === name)!;
let ctx: ToolContext;
const TASKS_ROOT = '/Users/someone/projects/harnesslab/tasks';
beforeEach(() => { ctx = { runDir: mkdtempSync(join(tmpdir(), 'hl-tools-')), tasksRoot: TASKS_ROOT, todo: [] }; });
const tool = (name: string, config = 'full'): Tool => {
  const t = toolsFor(cfg(config)).find(x => x.name === name);
  if (!t) throw new Error(`no tool ${name} in ${config}`);
  return t;
};

describe('resolveInside', () => {
  it('resolves relative paths inside the run dir', () => {
    expect(resolveInside(ctx.runDir, 'src/a.js')).toBe(join(ctx.runDir, 'src/a.js'));
  });
  it('rejects ../ escapes and absolute paths outside', () => {
    expect(() => resolveInside(ctx.runDir, '../x')).toThrow('path escapes run dir');
    expect(() => resolveInside(ctx.runDir, '/etc/passwd')).toThrow('path escapes run dir');
  });
  it('rejects a symlink that points outside the run dir', () => {
    const outside = mkdtempSync(join(tmpdir(), 'hl-outside-'));
    writeFileSync(join(outside, 'secret.txt'), 'nope');
    symlinkSync(outside, join(ctx.runDir, 'escape'));
    expect(() => resolveInside(ctx.runDir, 'escape/secret.txt')).toThrow(/symlink/);
  });
  it('rejects a dangling symlink (writing through it would create a file outside)', () => {
    const target = join(mkdtempSync(join(tmpdir(), 'hl-outside-')), 'new.txt');
    symlinkSync(target, join(ctx.runDir, 'evil'));
    expect(() => resolveInside(ctx.runDir, 'evil')).toThrow(/symlink/);
    expect(existsSync(target)).toBe(false);
  });
  it('allows symlinks that stay inside', () => {
    mkdirSync(join(ctx.runDir, 'src'));
    symlinkSync(join(ctx.runDir, 'src'), join(ctx.runDir, 'alias'));
    expect(resolveInside(ctx.runDir, 'alias/a.js')).toBe(join(ctx.runDir, 'alias/a.js'));
  });
});

describe('checkCommand', () => {
  for (const cmd of ['sudo ls', 'curl https://x.com', 'wget x', 'ssh host', 'git push origin main', 'cat /etc/passwd',
    'cat ../hidden/a.test.js', `ls ${TASKS_ROOT}`, 'cat ../solution/a.js', 'rm -rf /']) {
    it(`denies (no sandbox): ${cmd}`, () => expect(checkCommand(cmd, ctx, { sandboxed: false }).kind).toBe('deny'));
  }
  for (const cmd of ['node --test "test/**/*.test.js"', 'cat src/a.js', "sed -i '' 's/a/b/' src/a.js", 'ls -la 2>/dev/null', 'grep -rn foo src',
    "cat > check.mjs <<'EOF'\n// verify edge cases\nconst x = 1; // done\nEOF", 'echo hi > /tmp/scratch.txt',
    `node -e "console.log(isIgnored('hidden/a.log', ['**/*.log']))"`, 'cat src/solution/helpers.js']) {
    it(`allows: ${cmd}`, () => expect(checkCommand(cmd, ctx, { sandboxed: false }).kind).toBe('allow'));
  }
  it('with the sandbox on, only grading-layout patterns are blocked (the kernel enforces the rest)', () => {
    expect(checkCommand("node -e \"if (/Unknown/.test(s)) x()\"", ctx, { sandboxed: true }).kind).toBe('allow');
    expect(checkCommand('cat /etc/hosts', ctx, { sandboxed: true }).kind).toBe('allow');
    expect(checkCommand('cat ../hidden/a.test.js', ctx, { sandboxed: true }).kind).toBe('deny');
    expect(checkCommand(`ls ${TASKS_ROOT}`, ctx, { sandboxed: true }).kind).toBe('deny');
  });
  it('allows absolute paths inside the run dir', () => {
    expect(checkCommand(`cat ${ctx.runDir}/src/a.js`, ctx).kind).toBe('allow');
  });
});

describe('safeEnv', () => {
  it('never contains the API key and sets HOME to the run dir', () => {
    process.env.HARNESSLAB_API_KEY = 'sk-should-not-leak';
    const env = safeEnv(ctx.runDir);
    expect(Object.values(env).join(' ')).not.toContain('sk-should-not-leak');
    expect(env.HOME).toBe(ctx.runDir);
    expect(env.PATH).toBeTruthy();
    expect(Object.keys(env).sort()).toEqual(expect.arrayContaining(['HOME', 'PATH']));
    expect(env.TMPDIR).toBe(join(ctx.runDir, '.tmp')); // private: no shared temp space between runs
    delete process.env.HARNESSLAB_API_KEY;
  });
});

describe('bash tool', () => {
  afterEach(() => setBashTimeoutForTests(undefined));
  it('runs in the run dir and reports exit code', async () => {
    writeFileSync(join(ctx.runDir, 'hello.txt'), 'hi');
    const r = await tool('bash').run({ command: 'cat hello.txt' }, ctx);
    expect(r.isError).toBe(false);
    expect(r.content).toContain('exit code: 0');
    expect(r.content).toContain('hi');
  });
  it('non-zero exit is information, not a tool error', async () => {
    const r = await tool('bash').run({ command: 'exit 3' }, ctx);
    expect(r.isError).toBe(false);
    expect(r.content).toContain('exit code: 3');
  });
  it('truncates huge output to the cap with a marker', async () => {
    const r = await tool('bash').run({ command: 'node -e "process.stdout.write(\'x\'.repeat(20000))"' }, ctx);
    expect(r.content.length).toBeLessThan(OUTPUT_CAP + 200);
    expect(r.content).toMatch(/chars truncated/);
  });
  it('kills a never-ending command and reports the timeout', async () => {
    setBashTimeoutForTests(500);
    const r = await tool('bash').run({ command: 'while true; do :; done' }, ctx);
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/timed out/i);
  });
  it('denied command does not run', async () => {
    const r = await tool('bash').run({ command: 'touch made.txt && cat ../hidden/a.test.js' }, ctx);
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/denied/i);
    expect(() => readFileSync(join(ctx.runDir, 'made.txt'))).toThrow();
  });
  it('missing command argument is a tool error', async () => {
    const r = await tool('bash').run({}, ctx);
    expect(r.isError).toBe(true);
    expect(r.content).toContain("'command'");
  });
});

describe('file tools', () => {
  it('read_file returns numbered lines and supports a range', async () => {
    writeFileSync(join(ctx.runDir, 'a.js'), 'one\ntwo\nthree\n');
    const all = await tool('read_file').run({ path: 'a.js' }, ctx);
    expect(all.content).toContain('1\tone');
    expect(all.content).toContain('3\tthree');
    const part = await tool('read_file').run({ path: 'a.js', start_line: 2, end_line: 2 }, ctx);
    expect(part.content).toBe('2\ttwo');
  });
  it('read_file on a missing file is an error', async () => {
    const r = await tool('read_file').run({ path: 'nope.js' }, ctx);
    expect(r.isError).toBe(true);
  });
  it('read_file refuses escapes', async () => {
    const r = await tool('read_file').run({ path: '../../etc/passwd' }, ctx);
    expect(r.isError).toBe(true);
    expect(r.content).toContain('escapes');
  });
  it('write_file creates parent dirs (whole-edit configs)', async () => {
    const r = await tool('write_file', 'baseline').run({ path: 'src/new/b.js', content: 'x' }, ctx);
    expect(r.isError).toBe(false);
    expect(readFileSync(join(ctx.runDir, 'src/new/b.js'), 'utf8')).toBe('x');
  });
  it('todo_write stores and returns the plan', async () => {
    const r = await tool('todo_write').run({ items: ['read code', 'fix bug'] }, ctx);
    expect(ctx.todo).toEqual(['read code', 'fix bug']);
    expect(r.content).toContain('fix bug');
  });
  it('finish returns the summary', async () => {
    const r = await tool('finish').run({ summary: 'fixed it' }, ctx);
    expect(r.finished).toEqual({ summary: 'fixed it' });
  });
});

describe('file tools refuse non-regular files (a FIFO would block the whole harness)', () => {
  // If the guard is missing, the sync open blocks until the helper process touches the FIFO (after 2s),
  // so a regression fails on timing instead of hanging the test run.
  const unblockLater = (pipe: string, mode: 'write' | 'read') =>
    spawn('sh', ['-c', mode === 'write' ? `sleep 2; echo x > "${pipe}"` : `sleep 2; cat "${pipe}" >/dev/null`], { detached: true, stdio: 'ignore' }).unref();
  it('read_file on a FIFO returns an error immediately', async () => {
    const pipe = join(ctx.runDir, 'p');
    execFileSync('mkfifo', [pipe]);
    unblockLater(pipe, 'write');
    const started = Date.now();
    const r = await tool('read_file').run({ path: 'p' }, ctx);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/not a regular file/);
  });
  it('write_file onto a FIFO returns an error immediately', async () => {
    const pipe = join(ctx.runDir, 'q');
    execFileSync('mkfifo', [pipe]);
    unblockLater(pipe, 'read');
    const started = Date.now();
    const r = await tool('write_file', 'whole-edit').run({ path: 'q', content: 'x' }, ctx);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(r.isError).toBe(true);
  });
  it('read_file on a directory says so', async () => {
    mkdirSync(join(ctx.runDir, 'd'));
    const r = await tool('read_file').run({ path: 'd' }, ctx);
    expect(r.content).toMatch(/not a regular file/);
  });
});

describe('edit_file tool (needs AUTHOR Task 5: applyEdit)', () => {
  it('applies a single exact match', async () => {
    mkdirSync(join(ctx.runDir, 'src'));
    writeFileSync(join(ctx.runDir, 'src/a.js'), 'const x = 1;\n');
    const r = await tool('edit_file').run({ path: 'src/a.js', old_str: 'x = 1', new_str: 'x = 2' }, ctx);
    expect(r.isError).toBe(false);
    expect(readFileSync(join(ctx.runDir, 'src/a.js'), 'utf8')).toBe('const x = 2;\n');
  });
  it('leaves the file untouched when the match fails', async () => {
    writeFileSync(join(ctx.runDir, 'a.js'), 'abc');
    const r = await tool('edit_file').run({ path: 'a.js', old_str: 'zzz', new_str: 'y' }, ctx);
    expect(r.isError).toBe(true);
    expect(readFileSync(join(ctx.runDir, 'a.js'), 'utf8')).toBe('abc');
  });
});

describe('toolsFor', () => {
  it('baseline offers read_file, bash, write_file, finish', () => {
    expect(toolsFor(cfg('baseline')).map(t => t.name)).toEqual(['read_file', 'bash', 'write_file', 'finish']);
  });
  it('full offers edit_file and todo_write, not write_file', () => {
    const names = toolsFor(cfg('full')).map(t => t.name);
    expect(names).toEqual(['read_file', 'bash', 'edit_file', 'todo_write', 'finish']);
  });
  it('every tool has a valid function definition', () => {
    for (const t of toolsFor(cfg('full'))) {
      expect(t.definition.type).toBe('function');
      expect((t.definition as any).function.name).toBe(t.name);
    }
  });
});
