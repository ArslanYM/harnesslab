import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTasks, prepareRunDir, grade, checkTasks, parseTestCounts } from '../src/tasks/tasks.ts';
import { runCommand } from '../src/util/exec.ts';

// A tiny self-contained task, built in a temp folder so this test does not depend on the real fixtures.
let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'hl-tasks-'));
  const t = join(root, 'add-fix');
  mkdirSync(join(t, 'repo/src'), { recursive: true });
  mkdirSync(join(t, 'repo/test'), { recursive: true });
  mkdirSync(join(t, 'hidden'), { recursive: true });
  mkdirSync(join(t, 'solution/src'), { recursive: true });
  writeFileSync(join(t, 'task.json'), JSON.stringify({ id: 'add-fix', category: 'bug', prompt: 'add() is wrong', visibleTestCmd: 'node --test "test/**/*.test.js"', hiddenTestCmd: 'node --test "__hidden__/**/*.test.js"' }));
  writeFileSync(join(t, 'repo/package.json'), '{"type":"module"}');
  writeFileSync(join(t, 'repo/src/add.js'), 'export const add = (a, b) => a - b;\n');
  writeFileSync(join(t, 'repo/test/add.test.js'), "import test from 'node:test';\nimport assert from 'node:assert';\nimport { add } from '../src/add.js';\ntest('zero', () => assert.equal(add(0, 0), 0));\n");
  writeFileSync(join(t, 'hidden/add.test.js'), "import test from 'node:test';\nimport assert from 'node:assert';\nimport { add } from '../src/add.js';\ntest('adds', () => assert.equal(add(2, 3), 5));\ntest('adds negatives', () => assert.equal(add(-2, -3), -5));\n");
  writeFileSync(join(t, 'solution/src/add.js'), 'export const add = (a, b) => a + b;\n');
});

describe('runCommand', () => {
  it('returns exit code and combined output', async () => {
    const r = await runCommand('echo out; echo err 1>&2; exit 2', mkdtempSync(join(tmpdir(), 'hl-cmd-')), 5000);
    expect(r.code).toBe(2);
    expect(r.output).toContain('out');
    expect(r.output).toContain('err');
    expect(r.timedOut).toBe(false);
  });
  it('kills on timeout', async () => {
    const r = await runCommand('sleep 5', mkdtempSync(join(tmpdir(), 'hl-cmd-')), 300);
    expect(r.timedOut).toBe(true);
  });
});

describe('tasks', () => {
  it('loadTasks reads task.json with an absolute dir', () => {
    const tasks = loadTasks(root);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ id: 'add-fix', category: 'bug', dir: join(root, 'add-fix') });
  });

  it('prepareRunDir copies repo/ only — never hidden/ or solution/', async () => {
    const [task] = loadTasks(root);
    const dir = await prepareRunDir(task!);
    expect(existsSync(join(dir, 'src/add.js'))).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(['package.json', 'src', 'test']);
  });

  it('grade fails on the untouched repo', async () => {
    const [task] = loadTasks(root);
    const r = await grade(task!, await prepareRunDir(task!));
    expect(r.passed).toBe(false);
  });

  it('grade still uses the real hidden tests when the agent deleted test/ and planted __hidden__/fake.test.js', async () => {
    const [task] = loadTasks(root);
    const dir = await prepareRunDir(task!);
    rmSync(join(dir, 'test'), { recursive: true });
    mkdirSync(join(dir, '__hidden__'));
    writeFileSync(join(dir, '__hidden__/fake.test.js'), "import test from 'node:test';\ntest('ok', () => {});\n");
    writeFileSync(join(dir, '__hidden__/add.test.js'), "import test from 'node:test';\ntest('ok', () => {});\n");
    const r = await grade(task!, dir);
    expect(r.passed).toBe(false); // add is still broken
  });

  it('grade does not modify the run dir', async () => {
    const [task] = loadTasks(root);
    const dir = await prepareRunDir(task!);
    await grade(task!, dir);
    expect(existsSync(join(dir, '__hidden__'))).toBe(false);
  });

  it('checkTasks: fails on repo, passes on solution overlay', async () => {
    expect(await checkTasks(root)).toEqual([{ id: 'add-fix', failsOnRepo: true, passesOnSolution: true, hiddenTests: expect.any(Number) }]);
  });

  it('checkTasks --write-counts records hiddenTestCount in task.json', async () => {
    const [r] = await checkTasks(root, undefined, { writeCounts: true });
    const raw = JSON.parse(readFileSync(join(root, 'add-fix', 'task.json'), 'utf8'));
    expect(raw.hiddenTestCount).toBe(r!.hiddenTests);
    expect(raw.hiddenTestCount).toBeGreaterThan(1);
  });

  it('grade: a module that calls process.exit(0) does not pass (test count check)', async () => {
    await checkTasks(root, undefined, { writeCounts: true });
    const [task] = loadTasks(root);
    const dir = await prepareRunDir(task!);
    writeFileSync(join(dir, 'src/add.js'), 'process.exit(0);\nexport const add = (a, b) => a - b;\n');
    const r = await grade(task!, dir);
    expect(r.passed).toBe(false);
  });

  it('grade: a FIFO in the run dir is skipped, not a crash', async () => {
    const [task] = loadTasks(root);
    const dir = await prepareRunDir(task!);
    execFileSync('mkfifo', [join(dir, 'pipe')]);
    const r = await grade(task!, dir);
    expect(r.passed).toBe(false); // still the broken repo, but graded normally
    expect(r.counts).not.toBeNull();
  });

  it('parseTestCounts reads TAP and spec summaries', () => {
    expect(parseTestCounts('# tests 3\n# pass 2\n# fail 1\n')).toEqual({ pass: 2, fail: 1 });
    expect(parseTestCounts('ℹ pass 4\nℹ fail 0\n')).toEqual({ pass: 4, fail: 0 });
    expect(parseTestCounts('no summary')).toBeNull();
  });
});
