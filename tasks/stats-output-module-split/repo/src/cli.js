// `qstat` entry point with injected I/O.
import { parseArgs, UsageError, USAGE } from './args.js';
import { readInput, ReadError } from './readers.js';
import { groupStats } from './stats.js';
import { render, OutputError } from './output.js';

const VALUE_STATS = new Set(['sum', 'mean', 'min', 'max', 'p50', 'p90', 'p99']);

/** Column descriptions for the stats table; value columns use the chosen unit. */
export function statColumns(opts) {
  const valueFormat = opts.unit === 'number' ? 'number' : opts.unit;
  return [
    { key: opts.by ?? 'group', label: opts.by ?? 'group', format: 'text', maxWidth: 24 },
    ...opts.stats.map(s => ({ key: s, format: s === 'count' ? 'integer' : VALUE_STATS.has(s) ? valueFormat : 'number' })),
    { key: 'share', format: 'percent' },
  ];
}

/** Run qstat. io: { readFile(path) -> string, stdout, stderr }. Returns an exit code. */
export function run(argv, io) {
  try {
    const opts = parseArgs(argv);
    const rows = readInput(io.readFile(opts.file), { type: opts.json ? 'json' : 'csv' });
    const table = groupStats(rows, { by: opts.by, field: opts.field, stats: opts.stats });
    const extra = opts.output === 'text' ? { border: opts.border } : {};
    io.stdout.write(render(table, { format: opts.output, columns: statColumns(opts), limit: opts.limit, ...extra }));
    return 0;
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr.write(`qstat: ${err.message}\n${USAGE}`);
      return 2;
    }
    if (err instanceof ReadError || err instanceof OutputError) {
      io.stderr.write(`qstat: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
}
