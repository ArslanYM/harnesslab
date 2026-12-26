#!/usr/bin/env node
// harnesslab CLI. Run with:  npx @arslanym/harnesslab <command> [options]   (from a checkout: npm run harnesslab -- <command>)
import { parseArgs } from 'node:util';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIGS, MODELS, findConfig } from '../harnesslab.config.ts';
import type { HarnessConfig, ModelSpec, Price, RunRecord } from './types.ts';
import { checkTasks, loadTasks } from './tasks/tasks.ts';
import { runOne } from './runner/run-one.ts';
import { BudgetError, inMatrix, latestPerCell, readMeta, readResults, runBench, type BenchMeta } from './runner/bench.ts';
import { fromStored, pinPrice, recordedSpec, samePrice } from './runner/manifest.ts';
import { createClient } from './providers/client.ts';
import { CHECK_MAX_TOKENS, checkModel, type CheckStep } from './providers/check.ts';
import { KeyStore, MissingKeyError, keyRule } from './providers/keys.ts';
import { KNOWN_MODELS, PRESETS } from './providers/presets.ts';
import { callCost, priceHelp, withPrice } from './providers/pricing.ts';
import { MODELS_FILE, labelOf, loadModelsFile, resolveModel, type ResolvedModel } from './providers/registry.ts';
import { addSandboxDeny, sandboxAvailable, workDirClash } from './util/sandbox.ts';
import { PACKAGE_ROOT } from './util/paths.ts';
import { bestConfig, buildReport, renderMarkdown, renderTerminal } from './report/report.ts';
import { readTrace } from './trace/tracer.ts';
import { toAiderYaml } from './export/aider.ts';
import { detectTheme, visibleWidth } from './ui/theme.ts';
import { banner, box, fitTo, header, label as labelFor, progressLine, resultCard, sep as sepFor, stepLine, switchPills } from './ui/render.ts';

const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };
// The package (a checkout, or node_modules/harnesslab after `npm i`) ships the task fixtures.
const ROOT = PACKAGE_ROOT;
const TASKS = join(ROOT, 'tasks');
// What the user owns lives where they ran the command: .env (the key) and runs/ (results, traces, reports).
const WORK = real(process.cwd());
let RUNS = join(WORK, 'runs');
const ENV_FILE = join(WORK, '.env');
// Every key this process reads goes through here, so traces and error messages can be scrubbed of all of them.
const keys = new KeyStore(ENV_FILE);
// Agent commands may read none of it: not the package (hidden tests, solutions), not the user's folder (.env, runs/).
addSandboxDeny(ROOT);
addSandboxDeny(TASKS);
addSandboxDeny(WORK);
/** --runs-dir: read benches from another folder (e.g. a checkout's runs/, read-only with report --no-write). */
const useRunsDir = (dir: string | undefined) => { if (dir) RUNS = resolve(dir); };
// The website's data file is only written from a checkout, where site/ sits next to the package root.
const SITE_DIR = join(ROOT, 'site');
const SITE_REPORT = existsSync(SITE_DIR) ? join(SITE_DIR, 'public', 'report.json') : undefined;
const VERSION: string = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
// How to call this CLI again, for hints: the bundle is what npx runs; the .ts source runs from a checkout.
const INVOKE = fileURLToPath(import.meta.url).endsWith('.ts') ? 'npm run harnesslab --' : 'npx @arslanym/harnesslab';
const t = detectTheme();
const rel = (p: string) => relative(process.cwd(), p) || '.';
const label = (s: string) => labelFor(t, s);
const sep = () => sepFor(t);

function help(): string {
  const indent = ' '.repeat(15);
  const cmd = (name: string, desc: string, ...opts: string[]) =>
    [`  ${t.bold(name.padEnd(13))}${desc}`, ...opts.map(o => `${indent}${t.muted(o)}`)];
  return [
    banner(t, VERSION), '',
    `  ${t.muted('usage')}  ${INVOKE} ${t.sky('<command>')} ${t.muted('[options]')}`, '',
    ...cmd('run', 'one task, one model, one config, with a live step log',
      '--task <id> [--model <name>] [--config <name>]',
      '[--edit whole|search-replace] [--test-feedback on|off]',
      '[--todo on|off] [--tool-repair on|off] [--max-steps N]'), '',
    ...cmd('bench', 'the matrix: tasks × models × configs × k, budget-guarded',
      '[--models a,b] [--configs a,b] [--tasks a,b] [--k 3]',
      '[--concurrency 4] [--max-usd 10] [--bench-id <id>] [--dry-run]',
      '[--runs-dir <dir>]'), '',
    ...cmd('report', 'pass@1 with 95% CIs, Δ vs full and $/task; writes',
      'REPORT.md, report.json and the website data',
      '[--bench-id <id>] (default: newest) [--runs-dir <dir>]',
      '[--no-write] (print only, write nothing)'), '',
    ...cmd('models', 'providers, which keys are set, and the known prices'), '',
    ...cmd('check-model', 'a tiny live call: key, tool call, second turn, usage',
      '<provider/model-id>  (under a cent on a cheap model)'), '',
    ...cmd('show', 'replay a saved trace as a step log', '<trace.jsonl>'), '',
    ...cmd('export', 'write the winning config for a model as an Aider config',
      '--format aider [--bench-id <id>] [--model <name>]',
      '[--test-cmd "npm test"] [--out file] [--runs-dir <dir>]'), '',
    ...cmd('check-tasks', 'verify fixtures: hidden tests fail on repo/, pass on',
      'solution/   [--only <id>]'), '',
    `  ${label('models')}${MODELS.map(m => m.label).join(sep())}`,
    `  ${label('')}${t.muted(`or <provider>/<model-id>, or a label from ./${MODELS_FILE}`)}`,
    `  ${label('configs')}${DEFAULT_CONFIGS.map(x => x.name).join(sep())}`,
  ].join('\n');
}

/**
 * The model's key comes from ./.env in the current folder, or else from an exported variable. It is read by this
 * process only and never put into any environment (no `--env-file`, no process.env), and tool subprocesses get an
 * allowlisted env (safeEnv), so no agent command and no `ps -E` inside the sandbox can see it.
 */
function apiKey(model: ResolvedModel): string {
  try {
    const { key, notice } = keys.keyFor(model);
    if (notice) console.error(`\n  ${t.muted(notice)}`);
    return key;
  } catch (e) {
    if (!(e instanceof MissingKeyError)) throw e;
    const [name, legacy] = e.names;
    console.error([
      '',
      `  ${t.fail('no API key found.')} ${t.muted('Nothing was called and nothing was spent.')}`,
      `  ${t.muted(`Give harnesslab the key for ${model.label} (${e.host}) in one of two ways:`)}`,
      `    ${t.ink(`export ${name}=...`)}`,
      `    ${t.ink(`echo ${name}=... >> .env`)}   ${t.muted(`(a .env in the folder you run from: ${WORK})`)}`,
      ...(legacy ? [`  ${t.muted(`${legacy} works too (DeepSeek only).`)}`] : []),
      '',
    ].join('\n'));
    process.exit(2);
  }
}

const priceText = (p: Price) => `$${p.inputMiss} in · $${p.inputHit} cached · $${p.output} out${p.tiers ? ' (more if long)' : ''}`;

const onOff = (v: string | undefined, name: string): boolean | undefined => {
  if (v === undefined) return undefined;
  if (v !== 'on' && v !== 'off') throw new Error(`--${name} must be on or off`);
  return v === 'on';
};
const list = (v: string | undefined) => (v ? v.split(',').map(s => s.trim()).filter(Boolean) : undefined);
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const posInt = (v: string | undefined, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number ≥ 1 (got "${v}")`);
  return n;
};
const sandboxLine = () => (sandboxAvailable()
  ? `${t.pass('●')} sandbox-exec ${t.muted('· no network · no home dir · no other runs')}`
  : t.fail('○ none · agent can read hidden tests; results untrustworthy'));

function printRunHeader(title: string, taskId: string, category: string, model: string, config: HarnessConfig): void {
  console.log('\n' + header(t, title) + '\n');
  console.log(`  ${label('task')}${taskId}${category ? t.muted(` · ${category}`) : ''}`);
  console.log(`  ${label('model')}${model}${t.muted(` · ${config.name}`)}`);
  console.log(`  ${label('harness')}${switchPills(t, config)}`);
  console.log(`  ${label('steps')}${t.muted('max')} ${config.maxSteps}`);
  console.log(`  ${label('sandbox')}${sandboxLine()}\n`);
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

/** Refuse to start from a folder whose deny would break agent commands (/, /usr, a folder holding the temp dir). */
function requireSafeWorkDir(): void {
  const clash = workDirClash(WORK);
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
  const model = await withPrice(resolveModel(values.model!, loadModelsFile(WORK)));
  requireSandbox();
  const key = apiKey(model); // fail fast, before anything is printed or called
  printRunHeader('run', task.id, task.category, model.label, config);

  const tracesDir = join(RUNS, 'adhoc', 'traces');
  const rec = await runOne({
    task, model, config, apiKey: key, secrets: keys.secrets(), benchId: 'adhoc', trial: Date.now() % 100000,
    tracesDir, tasksRoot: TASKS, onEvent: stepPrinter(),
  });
  console.log('\n' + resultCard(t, rec));
  const trace = join(tracesDir, `${rec.runId}.jsonl`);
  console.log(`\n  ${t.muted('replay')}  ${INVOKE} show ${rel(trace)}\n`);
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
    console.log(`  ${mark(ok)} ${r.id.padEnd(36)} ${t.muted((categories.get(r.id) ?? '').padEnd(9))}${t.muted('repo')} ${mark(r.failsOnRepo)}  ${t.muted('solution')} ${mark(r.passesOnSolution)}  ${t.muted(`${r.hiddenTests ?? '?'} tests`)}`);
  }
  const summary = `${rows.length - bad}/${rows.length} fixtures valid`;
  console.log(`\n  ${t.muted('repo ✓: hidden tests fail on repo/ · solution ✓: they pass on solution/')}`);
  console.log(`  ${bad ? t.bold(t.fail(summary)) : t.bold(t.pass(summary))}\n`);
  if (bad) process.exitCode = 1;
}

// ── bench ───────────────────────────────────────────────────────────────────
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

async function cmdBench(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    models: { type: 'string' }, configs: { type: 'string' }, tasks: { type: 'string' },
    k: { type: 'string', default: '3' }, concurrency: { type: 'string', default: '4' }, 'max-usd': { type: 'string', default: '10' },
    'bench-id': { type: 'string' }, 'dry-run': { type: 'boolean', default: false }, 'runs-dir': { type: 'string' },
  } });
  useRunsDir(values['runs-dir']);
  const entries = loadModelsFile(WORK);
  const resolved = (list(values.models) ?? ['deepseek-flash']).map(name => resolveModel(name, entries))
    .filter((m, i, all) => all.findIndex(x => x.label === m.label) === i);
  const configs = (list(values.configs) ?? DEFAULT_CONFIGS.map(c => c.name)).map(findConfig);
  const all = loadTasks(TASKS);
  const wanted = list(values.tasks);
  const tasks = wanted ? wanted.map(id => { const x = all.find(y => y.id === id); if (!x) throw new Error(`unknown task "${id}"`); return x; }) : all;
  const k = posInt(values.k, 'k'), concurrency = posInt(values.concurrency, 'concurrency'), maxUsd = Number(values['max-usd']);
  if (!(Number.isFinite(maxUsd) && maxUsd > 0)) throw new Error('--max-usd must be a positive, finite number of dollars');
  const benchId = values['bench-id'] ?? `bench-${stamp()}`;
  if (!SAFE_ID.test(benchId)) throw new Error('--bench-id may use letters, digits, ".", "_" and "-" only');
  const dryRun = values['dry-run']!;
  // A resumed bench keeps the prices it recorded; anything new is priced now, or refused.
  const specs = readMeta(join(RUNS, benchId))?.specs;
  const models: ModelSpec[] = await Promise.all(resolved.map(async m => {
    const recorded = recordedSpec(specs, m.label);
    if (!recorded) return withPrice(m);
    if (m.price && !samePrice(m.price, recorded.price)) console.error(`\n  ${t.muted(`${m.label}: the price has changed; this bench keeps the one it started with`)}`);
    return pinPrice(m, recorded);
  }));
  if (!dryRun) requireSandbox();
  const modelKeys = new Map(dryRun ? [] : models.map(m => [m.label, apiKey(m)])); // fail fast, before the plan is printed

  console.log('\n' + header(t, dryRun ? 'bench · dry run' : 'bench') + '\n');
  const live = process.stdout.isTTY;
  let lastLogged = 0;
  let stoppedEarly: 'budget' | 'errors' | undefined;
  let planOverBudget = false;
  try {
    const records = await runBench({
      benchId, runsDir: RUNS, tasks, models, configs, k, concurrency, maxUsd, dryRun,
      keyFor: m => modelKeys.get(m.label)!, secrets: keys.secrets(), tasksRoot: TASKS,
      onPlan: p => {
        const over = p.todo > 0 && p.spentUsd + p.estimateUsd > maxUsd;
        planOverBudget = over;
        const m = (s: string) => t.muted(s);
        console.log(box(t, [
          `${label('bench')}${t.bold(benchId)}`,
          `${label('matrix')}${tasks.length} ${m('tasks ×')} ${models.length} ${m('models ×')} ${configs.length} ${m('configs ×')} k=${k} ${m('=')} ${t.bold(String(p.cells))} ${m('runs')}`,
          `${label('to run')}${p.todo}${p.todo < p.cells ? m(`  (${p.cells - p.todo} already in results.jsonl, resuming)`) : ''}`,
          `${label('models')}${models.map(x => x.label).join(sep())}`,
          `${label('configs')}${configs.map(c => c.name).join(sep())}`,
          `${label('estimate')}~$${p.estimateUsd.toFixed(2)} ${m(models.every(x => x.provider === 'deepseek') ? 'at peak prices' : 'at list prices')}${p.spentUsd > 0 ? m(` + $${p.spentUsd.toFixed(2)} already spent`) : ''}`,
          `${label('budget')}$${maxUsd.toFixed(2)}  ${over ? t.fail('✗ over budget') : t.pass('✓ within budget')}`,
          `${label('sandbox')}${sandboxLine()}`,
        ]) + '\n');
        console.log(`  ${m('prices per 1M tokens')}`);
        for (const x of models) console.log(`  ${x.label}  ${m(priceText(x.price))}\n    ${m(`from ${x.priceSource ?? 'harnesslab.config.ts'}`)}`);
        console.log('');
      },
      onStop: reason => { stoppedEarly = reason; },
      onProgress: p => {
        const r = p.last!;
        const line = progressLine(t, p);
        if (live) {
          const tail = fitTo(`${r.taskId} · ${r.config}`, visibleWidth(line) + 4);
          process.stdout.write(`\r\x1b[2K${line}  ${r.passed ? t.pass('✓') : t.fail('✗')} ${t.muted(tail)}`);
          if (p.done === p.total) process.stdout.write('\n');
        } else if (p.done === p.total || p.done - lastLogged >= Math.max(1, Math.floor(p.total / 20))) {
          lastLogged = p.done;
          console.log(line);
        }
      },
    });
    if (dryRun) {
      console.log(`  ${t.muted('dry run: no model was called. Drop --dry-run to start.')}\n`);
      if (planOverBudget) process.exitCode = 3; // same code a real run would refuse with
      return;
    }
    if (stoppedEarly === 'budget') console.log(`\n  ${t.fail('⚠ stopped early: the next runs would pass --max-usd.')}\n    ${t.muted('Re-run the same command with a higher --max-usd to resume.')}`);
    if (stoppedEarly === 'errors') console.log(`\n  ${t.fail('⚠ stopped early: 5 runs in a row hit API/infrastructure errors.')}\n    ${t.muted('Check the key and the provider status (check-model <model> says what')}\n    ${t.muted('fails), then re-run the same command; error runs are retried.')}`);
    if (stoppedEarly) process.exitCode = 4;
    if (records.length) writeReport(benchId);
  } catch (e) {
    if (e instanceof BudgetError) {
      console.error(`  ${t.bold(t.fail('error:'))} ${e.message}\n  ${t.muted('Raise --max-usd, or shrink the matrix with --models / --configs / --tasks / --k.')}\n`);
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

function loadBench(benchId: string): { records: RunRecord[]; k: number; meta?: BenchMeta } {
  const dir = join(RUNS, benchId);
  if (!SAFE_ID.test(benchId) || !existsSync(dir)) throw new Error(`no bench "${benchId}" in ${rel(RUNS)}`);
  // One record per cell (a retried error is superseded), and only cells in the bench's own matrix.
  let records = latestPerCell(readResults(join(dir, 'results.jsonl')));
  const meta = readMeta(dir);
  if (meta) records = inMatrix(records, meta);
  if (!records.length) throw new Error(`no results in ${rel(dir)}`);
  return { records, k: meta?.k ?? Math.max(...records.map(r => r.trial)) + 1, meta };
}

/** Prints the terminal report; unless `write` is false, also writes REPORT.md, report.json and the website data. */
function writeReport(benchId: string, write = true): void {
  const { records, k, meta } = loadBench(benchId);
  const data = buildReport(records, k, meta?.models);
  if (meta?.specs) {
    data.models = Object.fromEntries(Object.entries(meta.specs).map(([name, s]) => [name, { provider: s.provider, id: s.id, price: s.price, priceSource: s.priceSource }]));
  }
  const dir = join(RUNS, benchId);
  if (write) {
    writeFileSync(join(dir, 'REPORT.md'), `# harnesslab report: ${benchId}\n\n${renderMarkdown(data)}`);
    writeFileSync(join(dir, 'report.json'), JSON.stringify(data, null, 2));
  }
  if (write && SITE_REPORT) {
    mkdirSync(join(SITE_DIR, 'public'), { recursive: true });
    writeFileSync(SITE_REPORT, JSON.stringify(data, null, 2));
  }
  console.log('\n' + header(t, `report · ${benchId}`));
  console.log(renderTerminal(t, data));
  const contaminated = data.rows.reduce((s, r) => s + r.contaminated, 0);
  if (contaminated) console.log(`\n  ${t.fail(`⚠ ${contaminated} run(s) touched hidden tests or solutions`)}\n    ${t.muted('and were graded as failures.')}`);
  if (!write) { console.log(`\n  ${t.muted('--no-write: nothing was written')}\n`); return; }
  const files = [join(dir, 'REPORT.md'), join(dir, 'report.json'), ...(SITE_REPORT ? [SITE_REPORT] : [])].map(f => rel(f));
  console.log(`\n  ${t.pass('✓')} ${t.muted('wrote')}  ${files.join(`\n${' '.repeat(11)}`)}\n`);
}

async function cmdReport(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    'bench-id': { type: 'string' }, 'runs-dir': { type: 'string' }, 'no-write': { type: 'boolean', default: false },
  } });
  useRunsDir(values['runs-dir']);
  writeReport(values['bench-id'] ?? newestBench(), !values['no-write']);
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
  else console.log(`\n  ${t.muted('(no run_end event: the run was interrupted)')}\n`);
}

// ── export ──────────────────────────────────────────────────────────────────
async function cmdExport(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: {
    format: { type: 'string', default: 'aider' }, 'bench-id': { type: 'string' }, model: { type: 'string' },
    'test-cmd': { type: 'string', default: 'npm test' }, out: { type: 'string' }, 'runs-dir': { type: 'string' },
  } });
  useRunsDir(values['runs-dir']);
  if (values.format !== 'aider') throw new Error(`unsupported --format "${values.format}" (supported: aider)`);
  const benchId = values['bench-id'] ?? newestBench();
  const { records, k, meta } = loadBench(benchId);
  const data = buildReport(records, k, meta?.models);
  const modelLabel = values.model ?? data.rows[0]?.model;
  if (!modelLabel) throw new Error('report has no rows');
  const best = bestConfig(data, modelLabel);
  if (!best) throw new Error(`no results for model "${modelLabel}" in ${benchId}`);
  // The bench recorded its models, so a model that is no longer (or never was) in the model file still exports.
  const stored = recordedSpec(meta?.specs, modelLabel);
  const model = stored ? fromStored(modelLabel, stored) : resolveModel(modelLabel, loadModelsFile(WORK));
  const yaml = toAiderYaml({ model, config: findConfig(best.config), row: best, testCmd: values['test-cmd']! });
  // To stdout: always plain YAML, never coloured (even under FORCE_COLOR), so `export > file.yml` is a valid config.
  if (!values.out) { process.stdout.write(yaml); return; }
  writeFileSync(values.out, yaml);
  console.log(`\n  ${t.pass('✓')} wrote ${values.out}\n    ${t.muted(`${modelLabel} → ${best.config} (${Math.round(best.pass1.mean * 100)}% pass@1)`)}\n`);
}

// ── models ──────────────────────────────────────────────────────────────────
async function cmdModels(argv: string[]): Promise<void> {
  parseArgs({ args: argv, options: {} });
  const entries = loadModelsFile(WORK);
  const set = (name: string | undefined, usual?: string) => (name
    ? `${t.pass('✓')} set${name === usual ? '' : t.muted(` (${name})`)}`
    : t.muted('· not set'));
  console.log('\n' + header(t, 'models') + '\n');
  console.log(`  ${t.bold('provider'.padEnd(12))}${t.bold('key variable'.padEnd(21))}${t.bold('key')}`);
  for (const [name, preset] of Object.entries(PRESETS)) {
    const rule = keyRule({ label: name, provider: name, baseURL: preset.baseURL });
    const state = preset.keyEnv ? set(keys.which(rule.names), preset.keyEnv) : t.muted('none needed (local)');
    console.log(`  ${name.padEnd(12)}${(preset.keyEnv ?? '—').padEnd(21)}${state}`);
  }
  console.log(`\n  ${t.bold('models with settings built in or in ./' + MODELS_FILE)} ${t.muted('($ per 1M tokens)')}`);
  // The user's own entries first claim their models, so a relabelled one isn't listed twice.
  const names = [...MODELS.map(m => m.label), ...entries.map(labelOf), ...Object.keys(KNOWN_MODELS)];
  const listed = new Set<string>();
  for (const name of names) {
    let m: ResolvedModel;
    try { m = resolveModel(name, entries); } catch { continue; } // several entries for one model: listed by label
    if (listed.has(m.label)) continue;
    listed.add(m.label);
    console.log(`  ${m.label}`);
    if (m.price) console.log(`    ${priceText(m.price)}\n    ${t.muted(`from ${m.priceSource}`)}`);
    else console.log(`    ${t.muted(m.provider === 'openrouter' ? 'price from OpenRouter\'s catalog at run time' : `no price: add one to ${MODELS_FILE}`)}`);
    if (m.apiKeyEnv) console.log(`    ${t.muted(m.apiKeyEnv)}  ${set(keys.which([m.apiKeyEnv]), m.apiKeyEnv)}`);
  }
  console.log(`\n  ${t.muted('openrouter/<id> is priced from OpenRouter\'s public catalog. Any other')}`);
  console.log(`  ${t.muted(`<provider>/<model-id> works once ./${MODELS_FILE} gives it a price.`)}\n`);
}

// ── check-model ─────────────────────────────────────────────────────────────
async function cmdCheckModel(argv: string[]): Promise<void> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} });
  const name = positionals[0];
  if (!name) throw new Error('usage: check-model <provider/model-id>  (or a model label)');
  const model = resolveModel(name, loadModelsFile(WORK));
  const print = (s: CheckStep) => {
    console.log(`  ${s.ok ? t.pass('✓') : t.fail('✗')} ${t.bold(s.name.padEnd(11))}${keys.redact(s.detail)}`);
    if (s.fix) console.log(`      ${t.muted('fix:')} ${keys.redact(s.fix)}`);
  };
  console.log('\n' + header(t, 'check-model') + '\n');
  console.log(`  ${label('model')}${model.label}`);
  console.log(`  ${label('endpoint')}${t.muted(model.baseURL)}\n`);

  let key: { key: string; name?: string; notice?: string };
  try {
    key = keys.keyFor(model);
  } catch (e) {
    if (!(e instanceof MissingKeyError)) throw e;
    print({ name: 'key', ok: false, detail: `${e.names.join(' or ')} is not set`, fix: `export ${e.names[0]}=..., or add that line to ./.env` });
    console.log('');
    process.exitCode = 1;
    return;
  }
  print({ name: 'key', ok: true, detail: key.name ? `${key.name} is set` : 'none needed, none sent' });

  const capped = Math.min(model.quirks?.maxTokens ?? CHECK_MAX_TOKENS, CHECK_MAX_TOKENS);
  const spec: ModelSpec = { ...model, price: model.price ?? { inputHit: 0, inputMiss: 0, output: 0 }, quirks: { ...model.quirks, maxTokens: capped } };
  const result = await checkModel(model, createClient(spec, key.key, { maxRetries: 2 }), key.name);
  result.steps.forEach(print);

  let ok = result.ok;
  try {
    const priced = await withPrice(model);
    const usd = result.usages.reduce((s, u) => s + callCost(u, priced), 0);
    print({ name: 'price', ok: true, detail: `this check cost about $${usd.toFixed(5)}` });
    console.log(`      ${t.muted(`from ${priced.priceSource}`)}`);
  } catch {
    ok = false;
    print({ name: 'price', ok: false, detail: 'unknown, so run and bench will refuse this model' });
    console.log('\n' + priceHelp(model).split('\n').map(l => `  ${l}`).join('\n'));
  }
  console.log(`\n  ${ok ? t.bold(t.pass(`${model.label} is ready to bench`)) : t.bold(t.fail(`${model.label} is not ready`))}\n`);
  if (!ok) process.exitCode = 1;
}

const COMMANDS: Record<string, (argv: string[]) => Promise<void>> = {
  run: cmdRun,
  bench: cmdBench,
  report: cmdReport,
  show: cmdShow,
  export: cmdExport,
  models: cmdModels,
  'check-model': cmdCheckModel,
  'check-tasks': cmdCheckTasks,
};

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { console.log(help() + '\n'); return; }
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') { console.log(VERSION); return; }
  const fn = COMMANDS[cmd];
  if (!fn) { console.error(`\n  ${t.bold(t.fail('error:'))} unknown command "${cmd}"\n\n${help()}\n`); process.exitCode = 2; return; }
  if (rest.includes('--help') || rest.includes('-h')) { console.log(help() + '\n'); return; }
  await fn(rest);
}

// npx runs node_modules/.bin/harnesslab, a symlink to dist/cli.js: compare real paths, not the link.
if (process.argv[1] && real(resolve(process.argv[1])) === real(fileURLToPath(import.meta.url))) {
  main().catch(e => { console.error(`\n  ${t.bold(t.fail('error:'))} ${keys.redact((e as Error).message)}\n`); process.exitCode = 1; });
}
