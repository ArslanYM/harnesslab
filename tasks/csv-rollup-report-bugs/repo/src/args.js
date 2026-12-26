// Command-line argument parsing for `rollup`.

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

export const METRIC_OPS = Object.freeze(['count', 'sum', 'avg', 'min', 'max', 'distinct']);
export const OUTPUT_FORMATS = Object.freeze(['table', 'csv', 'json']);
export const INPUT_FORMATS = Object.freeze(['auto', 'csv', 'json']);

export const USAGE = `Usage: rollup [options] <file|->

Group the records of a CSV or JSON file and print aggregate metrics.

Options:
  -g, --group <cols>      comma-separated columns to group by (repeatable)
  -m, --metric <spec>     metric to compute: count | <op>:<column> (repeatable)
                          ops: ${METRIC_OPS.join(', ')}
  -s, --sort <col>[:dir]  sort rows by a column; dir is asc (default) or desc
  -n, --limit <n>         only print the first n rows
  -f, --format <fmt>      input format: ${INPUT_FORMATS.join(', ')} (default auto)
  -o, --output <fmt>      output format: ${OUTPUT_FORMATS.join(', ')} (default table)
  -d, --delimiter <char>  CSV field delimiter (default ",")
      --decimals <n>      decimals for non-integer metrics (default 2)
  -h, --help              show this help
`;

const ALIASES = {
  g: 'group',
  m: 'metric',
  s: 'sort',
  n: 'limit',
  f: 'format',
  o: 'output',
  d: 'delimiter',
  h: 'help',
};

const TAKES_VALUE = new Set(['group', 'metric', 'sort', 'limit', 'format', 'output', 'delimiter', 'decimals']);
const FLAGS = new Set(['help']);

/** Parse "sum:amount" / "count" into { op, field }. */
export function parseMetric(spec) {
  const text = String(spec).trim();
  if (text === '') throw new UsageError('Empty metric');
  const colon = text.indexOf(':');
  const op = (colon === -1 ? text : text.slice(0, colon)).trim().toLowerCase();
  const field = colon === -1 ? null : text.slice(colon + 1).trim();
  if (!METRIC_OPS.includes(op)) {
    throw new UsageError(`Unknown metric "${op}" (expected one of ${METRIC_OPS.join(', ')})`);
  }
  if (field === '') throw new UsageError(`Metric "${op}" is missing a column name`);
  if (field === null && op !== 'count') throw new UsageError(`Metric "${op}" needs a column, e.g. ${op}:amount`);
  return { op, field };
}

/** Parse "total" / "total:desc" into { column, desc }. */
export function parseSort(spec) {
  const text = String(spec).trim();
  const m = /^(.*?)(?::(asc|desc))?$/i.exec(text);
  const column = m[1].trim();
  if (column === '') throw new UsageError('Sort column is empty');
  return { column, desc: (m[2] ?? 'asc').toLowerCase() === 'desc' };
}

function parseNonNegativeInt(value, name) {
  if (!/^\d+$/.test(value)) throw new UsageError(`--${name} must be a non-negative integer, got "${value}"`);
  return Number(value);
}

function splitList(value) {
  return value.split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * Parse argv (without node and script path) into an options object.
 * Supports `--name value`, `--name=value`, `-x value` and `--` to end options.
 */
export function parseArgs(argv) {
  const opts = {
    input: null,
    groupBy: [],
    metrics: [],
    sort: null,
    limit: null,
    format: 'auto',
    output: 'table',
    delimiter: ',',
    decimals: 2,
    help: false,
  };
  const positionals = [];
  let onlyPositionals = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (onlyPositionals || arg === '-' || !arg.startsWith('-')) {
      positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      onlyPositionals = true;
      continue;
    }
    let name;
    let value;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      value = eq === -1 ? undefined : arg.slice(eq + 1);
    } else {
      name = ALIASES[arg.slice(1)];
      if (!name || arg.length !== 2) throw new UsageError(`Unknown option "${arg}"`);
    }
    if (FLAGS.has(name)) {
      if (value !== undefined) throw new UsageError(`--${name} does not take a value`);
      opts[name] = true;
      continue;
    }
    if (!TAKES_VALUE.has(name)) throw new UsageError(`Unknown option "${arg}"`);
    if (value === undefined) {
      if (i + 1 >= argv.length) throw new UsageError(`--${name} needs a value`);
      value = argv[++i];
    }
    applyOption(opts, name, value);
  }

  if (opts.help) return opts;
  if (positionals.length === 0) throw new UsageError('Missing input file (use - for stdin)');
  if (positionals.length > 1) throw new UsageError(`Expected one input file, got ${positionals.length}`);
  opts.input = positionals[0];
  if (opts.metrics.length === 0) opts.metrics.push({ op: 'count', field: null });
  return opts;
}

function applyOption(opts, name, value) {
  switch (name) {
    case 'group':
      opts.groupBy.push(...splitList(value));
      break;
    case 'metric':
      for (const spec of splitList(value)) opts.metrics.push(parseMetric(spec));
      break;
    case 'sort':
      opts.sort = parseSort(value);
      break;
    case 'limit':
      opts.limit = parseNonNegativeInt(value, 'limit');
      break;
    case 'decimals':
      opts.decimals = parseNonNegativeInt(value, 'decimals');
      if (opts.decimals > 10) throw new UsageError('--decimals must be at most 10');
      break;
    case 'format':
      if (!INPUT_FORMATS.includes(value)) throw new UsageError(`Unknown input format "${value}"`);
      opts.format = value;
      break;
    case 'output':
      if (!OUTPUT_FORMATS.includes(value)) throw new UsageError(`Unknown output format "${value}"`);
      opts.output = value;
      break;
    case 'delimiter':
      if (value === '\\t' || value === 'tab') value = '\t';
      if (value.length !== 1 || value === '"' || value === '\n' || value === '\r') {
        throw new UsageError('--delimiter must be a single character other than a quote or newline');
      }
      opts.delimiter = value;
      break;
    default:
      throw new UsageError(`Unknown option "--${name}"`);
  }
}
