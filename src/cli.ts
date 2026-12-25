#!/usr/bin/env node
// harnesslab CLI. Run with:  npm run harnesslab -- <command> [options]
import { parseArgs } from 'node:util';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIGS, MODELS, findConfig, findModel } from '../harnesslab.config.ts';
import type { HarnessConfig } from './types.ts';
import { checkTasks, loadTasks } from './tasks/tasks.ts';
import { runOne } from './runner/run-one.ts';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TASKS = join(ROOT, 'tasks');
const RUNS = join(ROOT, 'runs');

const HELP = `harnesslab: profile which harness settings make a cheap model work

Commands:
  run --task <id> [--model <label>] [--config <name>] [--edit whole|search-replace]
      [--test-feedback on|off] [--todo on|off] [--tool-repair on|off] [--max-steps N]
  check-tasks [--only <id>]         verify every fixture: hidden tests fail on repo, pass on solution
  bench   (see: harnesslab bench --help)
  report  --bench-id <id>
  show    <trace.jsonl>
  export  --format aider --bench-id <id>

Models:  ${MODELS.map(m => m.label).join(', ')}
Configs: ${DEFAULT_CONFIGS.map(c => c.name).join(', ')}`;

function apiKey(): string {
  const k = process.env.HARNESSLAB_API_KEY;
  if (!k) { console.error('HARNESSLAB_API_KEY is not set. Put it in .env (see .env.example).'); process.exit(2); }
  return k;
}

const onOff = (v: string | undefined, name: string): boolean | undefined => {
  if (v === undefined) return undefined;
  if (v !== 'on' && v !== 'off') throw new Error(`--${name} must be on or off`);
  return v === 'on';
};

function short(s: unknown, n = 90): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

async function cmdRun(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    task: { type: 'string' }, model: { type: 'string', default: 'deepseek-flash' }, config: { type: 'string', default: 'full' },
    edit: { type: 'string' }, 'test-feedback': { type: 'string' }, todo: { type: 'string' }, 'tool-repair': { type: 'string' }, 'max-steps': { type: 'string' },
  } });
  if (!values.task) throw new Error('--task is required');
  const task = loadTasks(TASKS).find(t => t.id === values.task);
  if (!task) throw new Error(`unknown task "${values.task}". Try: ${loadTasks(TASKS).map(t => t.id).join(', ')}`);
  const base = findConfig(values.config!);
  const config: HarnessConfig = {
    ...base,
    name: values.edit || values['test-feedback'] || values.todo || values['tool-repair'] || values['max-steps'] ? `${base.name}+custom` : base.name,
    ...(values.edit && { edit: values.edit as HarnessConfig['edit'] }),
    ...(onOff(values['test-feedback'], 'test-feedback') !== undefined && { testFeedback: onOff(values['test-feedback'], 'test-feedback')! }),
    ...(onOff(values.todo, 'todo') !== undefined && { todo: onOff(values.todo, 'todo')! }),
    ...(onOff(values['tool-repair'], 'tool-repair') !== undefined && { toolRepair: onOff(values['tool-repair'], 'tool-repair')! }),
    ...(values['max-steps'] && { maxSteps: Number(values['max-steps']) }),
  };
  const model = findModel(values.model!);
  console.log(`▶ ${task.id} · ${model.label} · ${config.name}  (edit=${config.edit} feedback=${config.testFeedback} todo=${config.todo} repair=${config.toolRepair})\n`);

  let step = 0;
  const rec = await runOne({
    task, model, config, apiKey: apiKey(), benchId: 'adhoc', trial: Date.now() % 100000,
    tracesDir: join(RUNS, 'adhoc', 'traces'), tasksRoot: TASKS,
    onEvent: e => {
      if (e.type === 'model_call') { step = Number(e.step); if (e.content) console.log(`  ${step}  💬 ${short(e.content)}`); }
      if (e.type === 'tool_call') console.log(`  ${step}  🔧 ${e.name} ${short(e.args, 80)}`);
      if (e.type === 'tool_result' && e.isError) console.log(`       ⚠️  ${short(e.content, 100)}`);
      if (e.type === 'feedback') console.log(`       🧪 test feedback: ${short(e.output, 80)}`);
    },
  });
  console.log(`\n${rec.passed ? '✅ PASS' : rec.contaminated ? '🚫 FAIL (contaminated)' : '❌ FAIL'} · ${rec.stopReason} · ${rec.steps} steps · ${rec.usage.promptTokens + rec.usage.completionTokens} tokens · $${rec.costUsd.toFixed(4)} · ${(rec.wallMs / 1000).toFixed(1)}s`);
  console.log(`trace: runs/adhoc/traces/${rec.runId}.jsonl  (view with: npm run harnesslab -- show <file>)`);
}

async function cmdCheckTasks(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: { only: { type: 'string' } } });
  const rows = await checkTasks(TASKS, values.only);
  let bad = 0;
  for (const r of rows) {
    const okRow = r.failsOnRepo && r.passesOnSolution;
    if (!okRow) bad++;
    console.log(`${okRow ? '✓' : '✗'} ${r.id.padEnd(28)} failsOnRepo ${r.failsOnRepo ? '✓' : '✗'}   passesOnSolution ${r.passesOnSolution ? '✓' : '✗'}`);
  }
  console.log(`\n${rows.length - bad}/${rows.length} fixtures valid`);
  if (bad) process.exitCode = 1;
}

const COMMANDS: Record<string, (argv: string[]) => Promise<void>> = {
  run: cmdRun,
  'check-tasks': cmdCheckTasks,
};


async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') { console.log(HELP); return; }
  const fn = COMMANDS[cmd];
  if (!fn) { console.error(`unknown command "${cmd}"\n\n${HELP}`); process.exitCode = 2; return; }
  await fn(rest);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(`error: ${(e as Error).message}`); process.exitCode = 1; });
}
