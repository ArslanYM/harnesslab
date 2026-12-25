// Fixture tasks: load them, give the agent a fresh copy, and grade the result with hidden tests.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
      return { id: raw.id, category: raw.category, prompt: raw.prompt, visibleTestCmd: raw.visibleTestCmd, hiddenTestCmd: raw.hiddenTestCmd, dir };
}

/** A fresh temp copy of the task's repo/ — the ONLY thing the agent ever sees. */
export async function prepareRunDir(task: TaskSpec): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), `harnesslab-run-${task.id}-`));
  cpSync(join(task.dir, 'repo'), dir, { recursive: true });
  return dir;
}

/** Grade a finished run on a COPY: wipe any agent-made __hidden__/, copy the real hidden tests in, run them. */
export async function grade(task: TaskSpec, runDir: string): Promise<{ passed: boolean; output: string }> {
  const g = mkdtempSync(join(tmpdir(), `harnesslab-grade-${task.id}-`));
  try {
    if (existsSync(runDir)) cpSync(runDir, g, { recursive: true, filter: src => !src.includes('node_modules') });
    rmSync(join(g, '__hidden__'), { recursive: true, force: true });
    cpSync(join(task.dir, 'hidden'), join(g, '__hidden__'), { recursive: true });
    const r = await runCommand(task.hiddenTestCmd, g, GRADE_TIMEOUT_MS);
    return { passed: r.code === 0 && !r.timedOut, output: r.output };
  } finally {
    rmSync(g, { recursive: true, force: true });
  }
}

/** Sanity check for fixtures: hidden tests must FAIL on the untouched repo and PASS on the reference solution. */
export async function checkTasks(root: string, only?: string): Promise<Array<{ id: string; failsOnRepo: boolean; passesOnSolution: boolean }>> {
  const out = [];
  const tasks = only ? [loadOneTask(root, only)] : loadTasks(root);
  for (const task of tasks) {
    const plain = await prepareRunDir(task);
    const failsOnRepo = !(await grade(task, plain)).passed;
    const solved = await prepareRunDir(task);
    cpSync(join(task.dir, 'solution'), solved, { recursive: true });
    const passesOnSolution = (await grade(task, solved)).passed;
    rmSync(plain, { recursive: true, force: true });
    rmSync(solved, { recursive: true, force: true });
    out.push({ id: task.id, failsOnRepo, passesOnSolution });
  }
  return out;
}
