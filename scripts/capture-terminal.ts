// Captures REAL harnesslab CLI output, with 24-bit colour forced on and 80 columns, as ANSI text files that the
// website's terminal windows replay. It never calls the model API: it only runs --help, bench --dry-run, show,
// report --no-write and export, the API key is removed from the child environment, and any other command is refused.
//
// Usage:
//   npx tsx scripts/capture-terminal.ts --trace <trace.jsonl> --bench-id <id> --runs-dir <runs dir> [--out <dir>]
//
//   --trace     a saved trace, replayed with `show` → run.ans (step log + result card)
//   --bench-id  a bench in --runs-dir → report.ans (`report --no-write`) and export.ans (`export --format aider`)
//   --runs-dir  folder holding the bench (read-only: nothing is written there)
//   --out       where the .ans files go (default: site/public/terminal)
//
// Writes help.ans (--help), dryrun.ans (bench --dry-run over all tasks, in an empty temporary runs dir), run.ans,
// report.ans, export.ans. Example:
//   npx tsx scripts/capture-terminal.ts --trace ../harnesslab/runs/adhoc/traces/<run>.jsonl \
//     --bench-id pilot --runs-dir ../harnesslab/runs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const { values } = parseArgs({ options: {
  trace: { type: 'string' }, 'bench-id': { type: 'string' }, 'runs-dir': { type: 'string' },
  out: { type: 'string', default: join(ROOT, 'site', 'public', 'terminal') },
} });
if (!values.trace || !values['bench-id'] || !values['runs-dir']) {
  console.error('usage: npx tsx scripts/capture-terminal.ts --trace <trace.jsonl> --bench-id <id> --runs-dir <dir> [--out <dir>]');
  process.exit(2);
}
const out = resolve(values.out!);
mkdirSync(out, { recursive: true });

// The child gets colour forced to 24-bit and a fixed width, and no API key (nor a way to be handed one).
const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '3', COLORTERM: 'truecolor', COLUMNS: '80' };
for (const k of ['NO_COLOR', 'HARNESSLAB_API_KEY']) delete env[k];

function cli(args: string[]): string {
  const [cmd] = args;
  const safe = cmd === '--help' || cmd === 'show' || cmd === 'export' || (cmd === 'bench' && args.includes('--dry-run')) || (cmd === 'report' && args.includes('--no-write'));
  if (!safe) throw new Error(`refusing to run "${args.join(' ')}": only commands that never call the model API are allowed`);
  // The built bundle, so the screens show the command users type (npx …), not the from-source form.
  const bundle = join(ROOT, 'dist', 'cli.js');
  if (!existsSync(bundle)) throw new Error('dist/cli.js is missing: run "npm run build" first');
  return execFileSync(process.execPath, [bundle, ...args], { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function save(name: string, text: string): void {
  writeFileSync(join(out, name), text);
  console.log(`wrote ${join(out, name)} (${text.split('\n').length} lines)`);
}

const runsDir = resolve(values['runs-dir']!);
const emptyRuns = mkdtempSync(join(tmpdir(), 'harnesslab-capture-'));
try {
  save('help.ans', cli(['--help']));
  save('dryrun.ans', cli(['bench', '--dry-run', '--bench-id', 'my-first-bench', '--runs-dir', emptyRuns]));
  // `show` replays the trace with the same header and step log that `run` prints live; label it as the run it was.
  save('run.ans', cli(['show', resolve(values.trace!)]).replace(/ show · \S+\.jsonl/, ' run'));
  // --no-write keeps the capture read-only; its notice is about the capture, not what a user sees, so drop it.
  save('report.ans', (cli(['report', '--no-write', '--bench-id', values['bench-id']!, '--runs-dir', runsDir])).replace(/\n[^\n]*--no-write[^\n]*\n/, '\n'));
  // export always writes plain YAML (so it stays a valid file); the muted comments are added here, for the site only.
  const muted = (l: string) => (l.startsWith('#') ? `\x1b[38;2;139;148;160m${l}\x1b[39m` : l); // muted #8B94A0
  save('export.ans', cli(['export', '--format', 'aider', '--bench-id', values['bench-id']!, '--runs-dir', runsDir]).split('\n').map(muted).join('\n'));
} finally {
  rmSync(emptyRuns, { recursive: true, force: true });
}
