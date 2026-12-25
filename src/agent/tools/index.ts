// The agent's tools. Each is a plain object: a JSON-schema definition the model sees + a run() we execute.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { HarnessConfig, Tool, ToolContext, ToolDef, ToolResult } from '../../types.ts';
import { resolveInside } from './paths.ts';
import { checkCommand, safeEnv } from './bash-guard.ts';
import { applyEdit } from './edit-match.ts';

export const OUTPUT_CAP = 8000;
export const BASH_TIMEOUT_MS = 30_000;
let bashTimeoutOverride: number | undefined;
/** Test-only: shorten the bash timeout. */
export function setBashTimeoutForTests(ms: number | undefined): void { bashTimeoutOverride = ms; }

/** Keep the head and tail of long output — errors usually live at the end. */
export function capOutput(s: string): string {
  if (s.length <= OUTPUT_CAP) return s;
  const half = OUTPUT_CAP / 2;
  return `${s.slice(0, half)}\n…[${s.length - OUTPUT_CAP} chars truncated]…\n${s.slice(-half)}`;
}

const ok = (content: string): ToolResult => ({ content, isError: false });
const err = (content: string): ToolResult => ({ content, isError: true });

function def(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDef {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}

function str(args: Record<string, unknown>, key: string): string | ToolResult {
  const v = args[key];
  return typeof v === 'string' ? v : err(`missing required argument '${key}' (string)`);
}
const isResult = (x: unknown): x is ToolResult => typeof x === 'object' && x !== null && 'isError' in x;

function withPath(args: Record<string, unknown>, ctx: ToolContext): { abs: string; path: string } | ToolResult {
  const path = str(args, 'path');
  if (isResult(path)) return path;
  try { return { abs: resolveInside(ctx.runDir, path), path }; } catch (e) { return err((e as Error).message); }
}

const readFileTool: Tool = {
  name: 'read_file',
  definition: def('read_file', 'Read a file (relative path). Returns numbered lines. Optionally pass start_line/end_line (1-based, inclusive).',
    { path: { type: 'string' }, start_line: { type: 'integer' }, end_line: { type: 'integer' } }, ['path']),
  async run(args, ctx) {
    const p = withPath(args, ctx);
    if (isResult(p)) return p;
    let text: string;
    try { text = readFileSync(p.abs, 'utf8'); } catch { return err(`cannot read ${p.path}: no such file`); }
    const lines = text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const start = typeof args.start_line === 'number' ? Math.max(1, args.start_line) : 1;
    const end = typeof args.end_line === 'number' ? Math.min(lines.length, args.end_line) : lines.length;
    return ok(capOutput(lines.slice(start - 1, end).map((l, i) => `${start + i}\t${l}`).join('\n')));
  },
};

const bashTool: Tool = {
  name: 'bash',
  definition: def('bash', 'Run a shell command in the project directory (cwd). Use relative paths. Network access is not allowed. 30s timeout.',
    { command: { type: 'string' } }, ['command']),
  async run(args, ctx) {
    const command = str(args, 'command');
    if (isResult(command)) return command;
    const decision = checkCommand(command, ctx);
    if (decision.kind === 'deny') return err(`command denied: ${decision.reason}`);
    const timeout = bashTimeoutOverride ?? BASH_TIMEOUT_MS;
    return new Promise<ToolResult>(resolve => {
      // detached → own process group, so on timeout we can kill the command AND its children.
      const child = spawn('bash', ['-c', command], { cwd: ctx.runDir, env: safeEnv(ctx.runDir), detached: true });
      let out = '';
      let timedOut = false;
      const onData = (d: Buffer) => { out += d.toString(); if (out.length > OUTPUT_CAP * 20) out = out.slice(0, OUTPUT_CAP) + out.slice(-OUTPUT_CAP); };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } }, timeout);
      child.on('close', code => {
        clearTimeout(timer);
        if (timedOut) resolve(err(`command timed out after ${timeout / 1000}s and was killed\n${capOutput(out)}`));
        else resolve(ok(`exit code: ${code ?? 'unknown'}\n${capOutput(out)}`));
      });
      child.on('error', e => { clearTimeout(timer); resolve(err(`failed to start command: ${e.message}`)); });
    });
  },
};

const writeFileTool: Tool = {
  name: 'write_file',
  definition: def('write_file', 'Create or overwrite a file with the COMPLETE new content.', { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
  async run(args, ctx) {
    const p = withPath(args, ctx);
    if (isResult(p)) return p;
    const content = str(args, 'content');
    if (isResult(content)) return content;
    mkdirSync(dirname(p.abs), { recursive: true });
    writeFileSync(p.abs, content);
    return ok(`wrote ${Buffer.byteLength(content)} bytes to ${p.path}`);
  },
};

const editFileTool: Tool = {
  name: 'edit_file',
  definition: def('edit_file', 'Replace old_str with new_str in a file. old_str must match EXACTLY ONCE (include enough surrounding lines to be unique).',
    { path: { type: 'string' }, old_str: { type: 'string' }, new_str: { type: 'string' } }, ['path', 'old_str', 'new_str']),
  async run(args, ctx) {
    const p = withPath(args, ctx);
    if (isResult(p)) return p;
    const oldStr = str(args, 'old_str');
    if (isResult(oldStr)) return oldStr;
    const newStr = str(args, 'new_str');
    if (isResult(newStr)) return newStr;
    let text: string;
    try { text = readFileSync(p.abs, 'utf8'); } catch { return err(`cannot edit ${p.path}: no such file`); }
    const r = applyEdit(text, oldStr, newStr);
    if (!r.ok) return err(`edit failed in ${p.path}: ${r.error}`);
    writeFileSync(p.abs, r.content);
    return ok(`edited ${p.path}`);
  },
};

const todoTool: Tool = {
  name: 'todo_write',
  definition: def('todo_write', 'Replace your plan with this list of steps. Keep it current as you work.',
    { items: { type: 'array', items: { type: 'string' } } }, ['items']),
  async run(args, ctx) {
    const items = args.items;
    if (!Array.isArray(items) || !items.every(i => typeof i === 'string')) return err("missing required argument 'items' (array of strings)");
    ctx.todo.splice(0, ctx.todo.length, ...items);
    return ok(`plan updated:\n${items.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  },
};

const finishTool: Tool = {
  name: 'finish',
  definition: def('finish', 'Call when the task is complete. Summarise what you changed.', { summary: { type: 'string' } }, ['summary']),
  async run(args) {
    const summary = typeof args.summary === 'string' ? args.summary : '';
    return { content: 'finished', isError: false, finished: { summary } };
  },
};

export function toolsFor(cfg: HarnessConfig): Tool[] {
  return [
    readFileTool,
    bashTool,
    cfg.edit === 'search-replace' ? editFileTool : writeFileTool,
    ...(cfg.todo ? [todoTool] : []),
    finishTool,
  ];
}
