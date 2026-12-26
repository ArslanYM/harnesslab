#!/usr/bin/env node
// harnesslab CLI. Run with:  npx harnesslab <command> [options]   (from a checkout: npm run harnesslab -- <command>)
import { parseArgs } from 'node:util';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIGS, MODELS, findConfig, findModel } from '../harnesslab.config.ts';
import type { HarnessConfig, RunRecord } from './types.ts';
import { checkTasks, loadTasks } from './tasks/tasks.ts';
import { runOne } from './runner/run-one.ts';
import { BudgetError, inMatrix, latestPerCell, readResults, runBench, type BenchMeta } from './runner/bench.ts';
import { addSandboxDeny, nodePrefix, sandboxAvailable } from './util/sandbox.ts';
import { PACKAGE_ROOT } from './util/paths.ts';
import { bestConfig, buildReport, renderMarkdown, renderTerminal } from './report/report.ts';
import { readTrace } from './trace/tracer.ts';
import { toAiderYaml } from './export/aider.ts';
import { detectTheme } from './ui/theme.ts';
import { banner, box, header, progressLine, resultCard, stepLine, switchPills } from './ui/render.ts';

const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };
// The package (a checkout, or node_modules/harnesslab after `npm i`) ships the task fixtures.
const ROOT = PACKAGE_ROOT;
const TASKS = join(ROOT, 'tasks');
// What the user owns lives where they ran the command: .env (the key) and runs/ (results, traces, reports).
const WORK = real(process.cwd());
const RUNS = join(WORK, 'runs');
const ENV_FILE = join(WORK, '.env');
// Agent commands may read none of it: not the package (hidden tests, solutions), not the user's folder (.env, runs/).
addSandboxDeny(ROOT);
addSandboxDeny(TASKS);
addSandboxDeny(WORK);
// The website's data file is only written from a checkout, where site/ sits next to the package root.
const SITE_DIR = join(ROOT, 'site');
const SITE_REPORT = existsSync(SITE_DIR) ? join(SITE_DIR, 'public', 'report.json') : undefined;
const VERSION: string = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
// How to call this CLI again, for hints: the bundle is what npx runs; the .ts source runs from a checkout.
const INVOKE = fileURLToPath(import.meta.url).endsWith('.ts') ? 'npm run harnesslab --' : 'npx harnesslab';
const t = detectTheme();
const rel = (p: string) => relative(process.cwd(), p) || '.';

function help(): string {
  const c = (s: string) => t.ink(s.padEnd(13));
  const d = (s: string) => t.dust(s);
  const f = (s: string) => t.ash(s);
  const indent = ' '.repeat(13);
  return [
    banner(t, VERSION), '',
    `  ${t.bold(t.ink('usage'))}  ${f(INVOKE)} ${t.ink('<command>')} ${f('[options]')}`, '',
    `  ${c('run')}${d('one task, one model, one harness config, with a live step log')}`,
    `  ${indent}${f('--task <id> [--model <label>] [--config <name>] [--edit whole|search-replace]')}`,
    `  ${indent}${f('[--test-feedback on|off] [--todo on|off] [--tool-repair on|off] [--max-steps N]')}`,
    `  ${c('bench')}${d('the matrix: tasks × models × configs × k trials, with a budget guard')}`,
    `  ${indent}${f('[--models a,b] [--configs a,b] [--tasks a,b] [--k 3] [--concurrency 4]')}`,
    `  ${indent}${f('[--max-usd 10] [--bench-id <id>] [--dry-run]')}`,
    `  ${c('report')}${d('pass@1 with 95% CIs, Δ vs full, $/task → REPORT.md, report.json, the website')}`,
    `  ${indent}${f('[--bench-id <id>]   (default: the newest bench)')}`,
    `  ${c('show')}${d('replay a saved trace as a step log')}`,
    `  ${indent}${f('<trace.jsonl>')}`,
    `  ${c('export')}${d('write the winning config for a model as an Aider config')}`,
    `  ${indent}${f('--format aider [--bench-id <id>] [--model <label>] [--test-cmd "npm test"] [--out file]')}`,
    `  ${c('check-tasks')}${d('verify fixtures: hidden tests fail on repo/, pass on solution/')}`,
    `  ${indent}${f('[--only <id>]')}`, '',
    `  ${t.ash('models ')} ${MODELS.map((m, i) => t.series(i)(m.label)).join(t.ash(' · '))}`,
    `  ${t.ash('configs')} ${DEFAULT_CONFIGS.map(x => t.dust(x.name)).join(t.ash(' · '))}`,
  ].join('\n');
}

/**
 * The key comes from ./.env in the current folder, or else from an exported HARNESSLAB_API_KEY. It is read by
 * this process only and never put into any environment (no `--env-file`, no process.env), and tool subprocesses
 * get an allowlisted env (safeEnv), so no agent command and no `ps -E` inside the sandbox can see it.
 */
function apiKey(): string {
  let k: string | undefined;
  if (existsSync(ENV_FILE)) {
    const line = readFileSync(ENV_FILE, 'utf8').split('\n').find(l => /^\s*HARNESSLAB_API_KEY\s*=/.test(l));
    k = line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2') || undefined;
  }
  k ??= process.env.HARNESSLAB_API_KEY?.trim() || undefined;
  if (!k) {
    console.error([
      '',
      `  ${t.fail('no API key found.')} ${t.ash('Nothing was called and nothing was spent.')}`,
      `  ${t.ash('Give harnesslab a key for an OpenAI-compatible endpoint (DeepSeek by default) in one of two ways:')}`,
      `    ${t.ink('export HARNESSLAB_API_KEY=sk-...')}`,
      `    ${t.ink('echo HARNESSLAB_API_KEY=sk-... > .env')}   ${t.ash(`(a .env in the folder you run from: ${WORK})`)}`,
      '',
    ].join('\n'));
    process.exit(2);
  }
  return k;
}

const onOff = (v: string | undefined, name: string): boolean | undefined => {
  if (v === undefined) return undefined;
  if (v !== 'on' && v !== 'off') throw new Error(`--${name} must be on or off`);
  return v === 'on';
};
const list = (v: string | undefined) => (v ? v.split(',').map(s => s.trim()).filter(Boolean) : undefined);
const label = (s: string) => t.ash(s.padEnd(8));
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const posInt = (v: string | undefined, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number ≥ 1 (got "${v}")`);
  return n;
};
const sandboxLine = () => (sandboxAvailable()
  ? `${t.pass('●')} ${t.ink('sandbox-exec')} ${t.ash('· no network · no home dir · no other runs')}`
  : `${t.fail('○ none')} ${t.fail('· the agent can read hidden tests; results are not trustworthy')}`);

function printRunHeader(title: string, taskId: string, category: string, model: string, config: HarnessConfig): void {
  console.log('\n' + header(t, title) + '\n');
  console.log(`  ${label('task')} ${t.ink(taskId)} ${t.ash(`· ${category}`)}`);
  console.log(`  ${label('model')} ${t.ink(model)}`);
  console.log(`  ${label('harness')} ${switchPills(t, config)}  ${t.ash(`· max ${config.maxSteps} steps`)}`);
  console.log(`  ${label('sandbox')} ${sandboxLine()}\n`);
}

/** Turns trace events into step-log lines; the model_call event carries the step number. */
function stepPrinter(): (e: Record<string, unknown>) => void {
  let step = 0;
  return e => {
    if (e.type === 'model_call') step = Number(e.step ?? step + 1);
    const line = stepLine(t, e, step);
    if (line) console.log(line);
  };
}

/**
 * Without an OS sandbox the agent's shell commands run as you: they can read your home folder,
 * .env and the hidden tests, and reach the network. Refuse unless the user opts in explicitly.
 */
function requireSandbox(): void {
  requireSafeWorkDir();
  if (sandboxAvailable() || process.env.HARNESSLAB_NO_SANDBOX === '1') return;
  throw new Error(
    'no OS sandbox on this platform (harnesslab uses macOS sandbox-exec). Without it, the agent\'s shell commands run as you, ' +
    'with access to your home folder, .env, the network and the hidden tests. Set HARNESSLAB_NO_SANDBOX=1 to run anyway ' +
    '(ideally inside a container or VM); results are then not trustworthy.',
  );
}

const within = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
/**
 * The folder harnesslab runs from is denied to agent commands. If that folder contains the temp dir (where run
 * directories live) or the node install, denying it would break every command. Running from /, /private or /usr
 * makes no sense anyway, so refuse with a clear message.
 */
function requireSafeWorkDir(): void {
  const clash = [real(tmpdir()), nodePrefix()].find(p => within(p, WORK));
  if (clash) throw new Error(`run harnesslab from a project folder, not ${WORK} (it contains ${clash}, which agent commands need).`);
}

// ── run ─────────────────────────────────────────────────────────────────────
async function cmdRun(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    task: { type: 'string' }, model: { type: 'string', default: 'deepseek-flash' }, config: { type: 'string', default: 'full' },
    edit: { type: 'string' }, 'test-feedback': { type: 'string' }, todo: { type: 'string' }, 'tool-repair': { type: 'string' }, 'max-steps': { type: 'string' },
  } });
  const tasks = loadTasks(TASKS);
  if (!values.task) throw new Error(`--task is required. Try one of: ${tasks.map(x => x.id).join(', ')}`);
  const task = tasks.find(x => x.id === values.task);
  if (!task) throw new Error(`unknown task "${values.task}". Try one of: ${tasks.map(x => x.id).join(', ')}`);
  if (values.edit && values.edit !== 'whole' && values.edit !== 'search-replace') throw new Error('--edit must be whole or search-replace');
  const base = findConfig(values.config!);
  const tf = onOff(values['test-feedback'], 'test-feedback'), todo = onOff(values.todo, 'todo'), repair = onOff(values['tool-repair'], 'tool-repair');
  const custom = values.edit || tf !== undefined || todo !== undefined || repair !== undefined || values['max-steps'];
  const config: HarnessConfig = {
    ...base,
    name: custom ? `${base.name}+custom` : base.name,
    ...(values.edit && { edit: values.edit as HarnessConfig['edit'] }),
    ...(tf !== undefined && { testFeedback: tf }),
    ...(todo !== undefined && { todo }),
    ...(repair !== undefined && { toolRepair: repair }),
    ...(values['max-steps'] && { maxSteps: posInt(values['max-steps'], 'max-steps') }),
  };
  const model = findModel(values.model!);
  requireSandbox();
  const key = apiKey(); // fail fast, before anything is printed or called
  printRunHeader('run', task.id, task.category, model.label, config);

  const tracesDir = join(RUNS, 'adhoc', 'traces');
  const rec = await runOne({
    task, model, config, apiKey: key, benchId: 'adhoc', trial: Date.now() % 100000,
    tracesDir, tasksRoot: TASKS, onEvent: stepPrinter(),
  });
  console.log('\n' + resultCard(t, rec));
  const trace = join(tracesDir, `${rec.runId}.jsonl`);
  console.log(`\n  ${t.ash('replay')}  ${t.ink(`${INVOKE} show ${rel(trace)}`)}\n`);
}

// ── check-tasks ─────────────────────────────────────────────────────────────
async function cmdCheckTasks(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: { only: { type: 'string' }, 'write-counts': { type: 'boolean', default: false } } });
  console.log('\n' + header(t, 'check-tasks') + '\n');
  const rows = await checkTasks(TASKS, values.only, { writeCounts: values['write-counts'] });
  const categories = new Map(loadTasks(TASKS).map(x => [x.id, x.category]));
  const mark = (ok: boolean) => (ok ? t.pass('✓') : t.fail('✗'));
  let bad = 0;
  for (const r of rows) {
    const ok = r.failsOnRepo && r.passesOnSolution;
    if (!ok) bad++;
    console.log(`  ${mark(ok)} ${t.ink(r.id.padEnd(24))} ${t.ash((categories.get(r.id) ?? '').padEnd(10))} ${t.ash('fails on repo')} ${mark(r.failsOnRepo)}   ${t.ash('passes on solution')} ${mark(r.passesOnSolution)}   ${t.ash(`${r.hiddenTests ?? '?'} hidden tests`)}`);
  }
  const summary = `${rows.length - bad}/${rows.length} fixtures valid`;
  console.log(`\n  ${bad ? t.fail(summary) : t.pass(summary)}\n`);
  if (bad) process.exitCode = 1;
}

// ── bench ───────────────────────────────────────────────────────────────────
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

async function cmdBench(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    models: { type: 'string' }, configs: { type: 'string' }, tasks: { type: 'string' },
    k: { type: 'string', default: '3' }, concurrency: { type: 'string', default: '4' }, 'max-usd': { type: 'string', default: '10' },
    'bench-id': { type: 'string' }, 'dry-run': { type: 'boolean', default: false },
  } });
  const models = (list(values.models) ?? ['deepseek-flash']).map(findModel);
  const configs = (list(values.configs) ?? DEFAULT_CONFIGS.map(c => c.name)).map(findConfig);
  const all = loadTasks(TASKS);
  const wanted = list(values.tasks);
  const tasks = wanted ? wanted.map(id => { const x = all.find(y => y.id === id); if (!x) throw new Error(`unknown task "${id}"`); return x; }) : all;
  const k = posInt(values.k, 'k'), concurrency = posInt(values.concurrency, 'concurrency'), maxUsd = Number(values['max-usd']);
  if (!(Number.isFinite(maxUsd) && maxUsd > 0)) throw new Error('--max-usd must be a positive, finite number of dollars');
  const benchId = values['bench-id'] ?? `bench-${stamp()}`;
  if (!SAFE_ID.test(benchId)) throw new Error('--bench-id may use letters, digits, ".", "_" and "-" only');
  const dryRun = values['dry-run']!;
  if (!dryRun) requireSandbox();
  const key = dryRun ? '' : apiKey(); // fail fast, before the plan is printed

  console.log('\n' + header(t, dryRun ? 'bench · dry run' : 'bench') + '\n');
  const live = process.stdout.isTTY;
  let lastLogged = 0;
  let stoppedEarly: 'budget' | 'errors' | undefined;
  let planOverBudget = false;
  try {
    const records = await runBench({
      benchId, runsDir: RUNS, tasks, models, configs, k, concurrency, maxUsd, dryRun,
      apiKey: key, tasksRoot: TASKS,
      onPlan: p => {
        const over = p.todo > 0 && p.spentUsd + p.estimateUsd > maxUsd;
        planOverBudget = over;
        console.log(box(t, [
          `${label('bench')} ${t.ink(benchId)}`,
          `${label('matrix')} ${t.ink(String(tasks.length))} ${t.ash('tasks ×')} ${t.ink(String(models.length))} ${t.ash('models ×')} ${t.ink(String(configs.length))} ${t.ash('configs ×')} ${t.ink(`k=${k}`)} ${t.ash('=')} ${t.ink(String(p.cells))} ${t.ash('runs')}`,
          `${label('to run')} ${t.ink(String(p.todo))}${p.todo < p.cells ? t.ash(`  (${p.cells - p.todo} already in results.jsonl, resuming)`) : ''}`,
          `${label('models')} ${models.map(m => t.series(MODELS.indexOf(m))(m.label)).join(t.ash(' · '))}`,
          `${label('configs')} ${configs.map(c => t.dust(c.name)).join(t.ash(' · '))}`,
          `${label('estimate')} ${t.disk(`~$${p.estimateUsd.toFixed(2)}`)}${p.spentUsd > 0 ? t.ash(` + $${p.spentUsd.toFixed(2)} already spent`) : ''} ${t.ash(`(peak prices) · budget $${maxUsd.toFixed(2)}`)} ${over ? t.fail('✗ over budget') : t.pass('✓')}`,
          `${label('sandbox')} ${sandboxLine()}`,
        ]) + '\n');
      },
      onStop: reason => { stoppedEarly = reason; },
      onProgress: p => {
        const r = p.last!;
        const line = progressLine(t, p);
        if (live) {
          process.stdout.write(`\r\x1b[2K${line}  ${r.passed ? t.pass('✓') : t.fail('✗')} ${t.ash(`${r.taskId} · ${r.config}`)}`);
          if (p.done === p.total) process.stdout.write('\n');
        } else if (p.done === p.total || p.done - lastLogged >= Math.max(1, Math.floor(p.total / 20))) {
          lastLogged = p.done;
          console.log(line);
        }
      },
    });
    if (dryRun) {
      console.log(`  ${t.ash('dry run: nothing was called. Drop --dry-run to start.')}\n`);
      if (planOverBudget) process.exitCode = 3; // same code a real run would refuse with
      return;
    }
    if (stoppedEarly === 'budget') console.log(`\n  ${t.fail('⚠ stopped early: the next runs would pass --max-usd.')} ${t.ash('Re-run the same command with a higher --max-usd to resume.')}`);
    if (stoppedEarly === 'errors') console.log(`\n  ${t.fail('⚠ stopped early: 5 runs in a row hit API/infrastructure errors.')} ${t.ash('Check the key and the provider status, then re-run the same command; error runs are retried.')}`);
    if (stoppedEarly) process.exitCode = 4;
    if (records.length) writeReport(benchId);
  } catch (e) {
    if (e instanceof BudgetError) {
      console.error(`  ${t.fail(e.message)}\n  ${t.ash('Raise --max-usd, or shrink the matrix with --models / --configs / --tasks / --k.')}\n`);
      process.exitCode = 3;
      return;
    }
    throw e;
  }
}

// ── report ──────────────────────────────────────────────────────────────────
function newestBench(): string {
  if (!existsSync(RUNS)) throw new Error('no runs/ yet. Run a bench first.');
  const ids = readdirSync(RUNS).filter(d => d !== 'adhoc' && existsSync(join(RUNS, d, 'results.jsonl')) && readResults(join(RUNS, d, 'results.jsonl')).length > 0)
    .sort((a, b) => statSync(join(RUNS, b, 'results.jsonl')).mtimeMs - statSync(join(RUNS, a, 'results.jsonl')).mtimeMs);
  if (!ids.length) throw new Error('no bench results in runs/. Run a bench first.');
  return ids[0]!;
}

function loadBench(benchId: string): { records: RunRecord[]; k: number } {
  const dir = join(RUNS, benchId);
  if (!SAFE_ID.test(benchId) || !existsSync(dir)) throw new Error(`no bench "${benchId}" in ${rel(RUNS)}`);
  // One record per cell (a retried error is superseded), and only cells in the bench's own matrix.
  let records = latestPerCell(readResults(join(dir, 'results.jsonl')));
  const metaFile = join(dir, 'bench.json');
  const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) as BenchMeta : undefined;
  if (meta) records = inMatrix(records, meta);
  if (!records.length) throw new Error(`no results in ${rel(dir)}`);
  return { records, k: meta?.k ?? Math.max(...records.map(r => r.trial)) + 1 };
}

function writeReport(benchId: string): void {
  const { records, k } = loadBench(benchId);
  const data = buildReport(records, k);
  const dir = join(RUNS, benchId);
  writeFileSync(join(dir, 'REPORT.md'), `# harnesslab report: ${benchId}\n\n${renderMarkdown(data)}`);
  writeFileSync(join(dir, 'report.json'), JSON.stringify(data, null, 2));
  if (SITE_REPORT) {
    mkdirSync(join(SITE_DIR, 'public'), { recursive: true });
    writeFileSync(SITE_REPORT, JSON.stringify(data, null, 2));
  }
  console.log('\n' + header(t, `report · ${benchId}`));
  console.log(renderTerminal(t, data));
  const contaminated = data.rows.reduce((s, r) => s + r.contaminated, 0);
  if (contaminated) console.log(`\n  ${t.fail(`⚠ ${contaminated} run(s) touched hidden tests or solutions and were graded as failures.`)}`);
  console.log(`\n  ${t.ash('wrote')} ${t.dust(rel(join(dir, 'REPORT.md')))} ${t.ash('·')} ${t.dust(rel(join(dir, 'report.json')))}${SITE_REPORT ? ` ${t.ash('·')} ${t.dust(rel(SITE_REPORT))}` : ''}\n`);
}

async function cmdReport(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: { 'bench-id': { type: 'string' } } });
  writeReport(values['bench-id'] ?? newestBench());
}

// ── show ────────────────────────────────────────────────────────────────────
async function cmdShow(argv: string[]): Promise<void> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} });
  const file = positionals[0];
  if (!file) throw new Error('usage: show <trace.jsonl>');
  if (!existsSync(file)) throw new Error(`no such file: ${file}`);
  const events = readTrace(file);
  const start = events.find(e => e.type === 'run_start');
  const end = events.find(e => e.type === 'run_end');
  if (start) {
    const category = loadTasks(TASKS).find(x => x.id === start.taskId)?.category ?? '';
    printRunHeader(`show · ${basename(file)}`, String(start.taskId), category, String(start.model), start.config as HarnessConfig);
  } else {
    console.log('\n' + header(t, `show · ${basename(file)}`) + '\n');
  }
  const print = stepPrinter();
  for (const e of events) print(e);
  if (end) console.log('\n' + resultCard(t, end as unknown as RunRecord) + '\n');
  else console.log(`\n  ${t.ash('(no run_end event: the run was interrupted)')}\n`);
}

// ── export ──────────────────────────────────────────────────────────────────
async function cmdExport(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    format: { type: 'string', default: 'aider' }, 'bench-id': { type: 'string' }, model: { type: 'string' },
    'test-cmd': { type: 'string', default: 'npm test' }, out: { type: 'string' },
  } });
  if (values.format !== 'aider') throw new Error(`unsupported --format "${values.format}" (supported: aider)`);
  const benchId = values['bench-id'] ?? newestBench();
  const { records, k } = loadBench(benchId);
  const data = buildReport(records, k);
  const modelLabel = values.model ?? data.rows[0]?.model;
  if (!modelLabel) throw new Error('report has no rows');
  const best = bestConfig(data, modelLabel);
  if (!best) throw new Error(`no results for model "${modelLabel}" in ${benchId}`);
  const yaml = toAiderYaml({ model: findModel(modelLabel), config: findConfig(best.config), row: best, testCmd: values['test-cmd']! });
  if (!values.out) { process.stdout.write(yaml); return; }
  writeFileSync(values.out, yaml);
  console.log(`\n  ${t.pass('✓')} ${t.ink(`wrote ${values.out}`)} ${t.ash(`· ${modelLabel} → ${best.config} (${Math.round(best.pass1.mean * 100)}% pass@1)`)}\n`);
}

const COMMANDS: Record<string, (argv: string[]) => Promise<void>> = {
  run: cmdRun,
  bench: cmdBench,
  report: cmdReport,
  show: cmdShow,
  export: cmdExport,
  'check-tasks': cmdCheckTasks,
};

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { console.log(help() + '\n'); return; }
  const fn = COMMANDS[cmd];
  if (!fn) { console.error(`${t.fail(`unknown command "${cmd}"`)}\n\n${help()}`); process.exitCode = 2; return; }
  if (rest.includes('--help') || rest.includes('-h')) { console.log(help() + '\n'); return; }
  await fn(rest);
}

// npx runs node_modules/.bin/harnesslab, a symlink to dist/cli.js: compare real paths, not the link.
if (process.argv[1] && real(resolve(process.argv[1])) === real(fileURLToPath(import.meta.url))) {
  main().catch(e => { console.error(`\n  ${t.fail('error:')} ${(e as Error).message}\n`); process.exitCode = 1; });
}
