// Fixture tasks: load them, give the agent a fresh copy, and grade the result with hidden tests.
import { cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { TaskSpec } from '../types.ts';
import { runCommand } from '../util/exec.ts';

export const GRADE_TIMEOUT_MS = 60_000;
const CATEGORIES = ['bug', 'feature', 'refactor', 'spec'] as const;

export function loadTasks(root: string): TaskSpec[] {
  const abs = resolve(root);
  return readdirSync(abs, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(abs, d.name, 'task.json')))
    .map(d => loadOneTask(abs, d.name))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function loadOneTask(root: string, name: string): TaskSpec {
      const dir = join(resolve(root), name);
      const raw = JSON.parse(readFileSync(join(dir, 'task.json'), 'utf8'));
      for (const k of ['id', 'category', 'prompt', 'visibleTestCmd', 'hiddenTestCmd']) {
        if (typeof raw[k] !== 'string' || !raw[k]) throw new Error(`${dir}/task.json: missing "${k}"`);
      }
      if (!CATEGORIES.includes(raw.category)) throw new Error(`${dir}/task.json: bad category "${raw.category}"`);
      if (raw.id !== name) throw new Error(`${dir}/task.json: id "${raw.id}" must match folder name`);
      if (raw.hiddenTestCount !== undefined && !(Number.isInteger(raw.hiddenTestCount) && raw.hiddenTestCount > 0)) throw new Error(`${dir}/task.json: hiddenTestCount must be a positive integer`);
      return { id: raw.id, category: raw.category, prompt: raw.prompt, visibleTestCmd: raw.visibleTestCmd, hiddenTestCmd: raw.hiddenTestCmd, hiddenTestCount: raw.hiddenTestCount, dir };
}

/** A fresh temp copy of the task's repo/ — the ONLY thing the agent ever sees. */
export async function prepareRunDir(task: TaskSpec): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), `harnesslab-run-${task.id}-`));
  cpSync(join(task.dir, 'repo'), dir, { recursive: true });
  return dir;
}

/** Pass/fail counts from node --test output (TAP "# pass N", or the spec reporter's "ℹ pass N"). */
export function parseTestCounts(output: string): { pass: number; fail: number } | null {
  const pass = output.match(/^(?:#|ℹ) pass (\d+)\s*$/m);
  const fail = output.match(/^(?:#|ℹ) fail (\d+)\s*$/m);
  return pass && fail ? { pass: Number(pass[1]), fail: Number(fail[1]) } : null;
}

// Only plain files, directories and symlinks are copied for grading: a FIFO or socket would hang or crash the copy.
const copyable = (src: string) => {
  if (src.includes('node_modules') || basename(src) === '.tmp') return false;
  try { const st = lstatSync(src); return st.isFile() || st.isDirectory() || st.isSymbolicLink(); } catch { return false; }
};

/**
 * Grade a finished run on a COPY: wipe any agent-made __hidden__/, copy the real hidden tests in, run them (sandboxed).
 * Pass = exit 0, no failures, and (when the task records it) exactly the expected number of passing tests.
 */
export async function grade(task: TaskSpec, runDir: string): Promise<{ passed: boolean; output: string; counts: { pass: number; fail: number } | null }> {
  const g = mkdtempSync(join(tmpdir(), `harnesslab-grade-${task.id}-`));
  try {
    try {
      if (existsSync(runDir)) cpSync(runDir, g, { recursive: true, filter: copyable });
    } catch (e) {
      return { passed: false, output: `grading copy failed: ${(e as Error).message}`, counts: null };
    }
    rmSync(join(g, '__hidden__'), { recursive: true, force: true });
    cpSync(join(task.dir, 'hidden'), join(g, '__hidden__'), { recursive: true });
    const r = await runCommand(task.hiddenTestCmd, g, GRADE_TIMEOUT_MS);
    const counts = parseTestCounts(r.output);
    const countOk = !!counts && counts.fail === 0 && counts.pass > 0 && (task.hiddenTestCount === undefined || counts.pass === task.hiddenTestCount);
    return { passed: r.code === 0 && !r.timedOut && countOk, output: r.output, counts };
  } finally {
    rmSync(g, { recursive: true, force: true });
  }
}

/** Sanity check for fixtures: hidden tests must FAIL on the untouched repo and PASS on the reference solution. */
export async function checkTasks(root: string, only?: string, opts: { writeCounts?: boolean } = {}): Promise<Array<{ id: string; failsOnRepo: boolean; passesOnSolution: boolean; hiddenTests: number | null }>> {
  const out = [];
  const tasks = only ? [loadOneTask(root, only)] : loadTasks(root);
  for (const task of tasks) {
    const plain = await prepareRunDir(task);
    const failsOnRepo = !(await grade(task, plain)).passed;
    const solved = await prepareRunDir(task);
    cpSync(join(task.dir, 'solution'), solved, { recursive: true });
    if (opts.writeCounts) delete task.hiddenTestCount; // measure fresh
    const sol = await grade(task, solved);
    const passesOnSolution = sol.passed;
    rmSync(plain, { recursive: true, force: true });
    rmSync(solved, { recursive: true, force: true });
    if (opts.writeCounts && passesOnSolution && sol.counts) {
      const file = join(task.dir, 'task.json');
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      raw.hiddenTestCount = sol.counts.pass;
      writeFileSync(file, JSON.stringify(raw, null, 2) + '\n');
    }
    out.push({ id: task.id, failsOnRepo, passesOnSolution, hiddenTests: sol.counts?.pass ?? null });
  }
  return out;
}
