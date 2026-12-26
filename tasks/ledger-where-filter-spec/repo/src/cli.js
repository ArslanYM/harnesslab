// `ledger` command line: argument parsing and the injected-I/O entry point.
import { InputError } from './csv-reader.js';
import { FilterSyntaxError } from './filter.js';
import { buildLedgerReport, ReportError } from './pipeline.js';
import { RENDERERS, renderTable } from './table.js';

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

export const HELP = `Usage: ledger [options] <file.csv|->

  -w, --where <expr>     keep rows matching a filter expression (repeatable, all must match)
  -l, --list [cols]      list matching rows (optionally only these comma-separated columns)
  -b, --by <col>         group rows by a column
  -s, --sum <cols>       total these comma-separated amount columns per group
      --sort <key>[:desc] sort groups by key, count or a summed column
  -t, --top <n>          keep only the first n rows of output
  -f, --format <fmt>     ${Object.keys(RENDERERS).join(' | ')} (default text)
  -d, --delimiter <c>    input delimiter (default ",")
  -h, --help             show this help
`;

const SHORT = { w: 'where', l: 'list', b: 'by', s: 'sum', t: 'top', f: 'format', d: 'delimiter', h: 'help' };
const LONG = new Set(['where', 'list', 'by', 'sum', 'sort', 'top', 'format', 'delimiter', 'help']);

const csvList = v => v.split(',').map(s => s.trim()).filter(Boolean);

export function parseArgs(argv) {
  const opts = { file: null, where: [], list: null, by: null, sum: [], sort: null, top: null, format: 'text', delimiter: ',', help: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-' || !arg.startsWith('-')) {
      rest.push(arg);
      continue;
    }
    let name;
    let inline;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      name = arg.slice(2, eq === -1 ? undefined : eq);
      inline = eq === -1 ? undefined : arg.slice(eq + 1);
      if (!LONG.has(name)) throw new UsageError(`Unknown option ${arg}`);
    } else {
      name = SHORT[arg.slice(1)];
      if (!name) throw new UsageError(`Unknown option ${arg}`);
    }
    const next = () => {
      if (inline !== undefined) return inline;
      if (i + 1 >= argv.length) throw new UsageError(`Option --${name} needs a value`);
      return argv[++i];
    };
    switch (name) {
      case 'help':
        opts.help = true;
        break;
      case 'where':
        opts.where.push(next());
        break;
      case 'list': {
        // --list takes an optional value: only consume the next arg if it is not an option or the file
        const peek = inline ?? argv[i + 1];
        const looksLikeCols = inline !== undefined || (peek !== undefined && !peek.startsWith('-') && i + 2 < argv.length);
        opts.list = looksLikeCols ? csvList(next()) : [];
        break;
      }
      case 'by':
        opts.by = next().trim();
        break;
      case 'sum':
        opts.sum.push(...csvList(next()));
        break;
      case 'sort': {
        const [by, dir = 'asc'] = next().split(':');
        if (!['asc', 'desc'].includes(dir)) throw new UsageError(`Bad sort direction "${dir}"`);
        opts.sort = { by: by.trim(), desc: dir === 'desc' };
        break;
      }
      case 'top': {
        const v = next();
        if (!/^\d+$/.test(v)) throw new UsageError(`--top expects a whole number, got "${v}"`);
        opts.top = Number(v);
        break;
      }
      case 'format': {
        const v = next();
        if (!(v in RENDERERS)) throw new UsageError(`Unknown format "${v}"`);
        opts.format = v;
        break;
      }
      case 'delimiter': {
        let v = next();
        if (v === '\\t') v = '\t';
        if (v.length !== 1) throw new UsageError('--delimiter must be one character');
        opts.delimiter = v;
        break;
      }
    }
  }
  if (!opts.help) {
    if (rest.length !== 1) throw new UsageError(rest.length ? 'Only one input file is allowed' : 'No input file given');
    opts.file = rest[0];
  }
  return opts;
}

/**
 * Run the CLI with injected I/O. Returns the exit code:
 * 0 success, 1 input/report error, 2 usage error or invalid --where expression.
 */
export function run(argv, io) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    io.stderr.write(`ledger: ${err.message}\n${HELP}`);
    return 2;
  }
  if (opts.help) {
    io.stdout.write(HELP);
    return 0;
  }
  try {
    const text = opts.file === '-' ? io.stdin ?? '' : io.readFile(opts.file);
    const table = buildLedgerReport(text, opts);
    io.stdout.write(renderTable(table, opts.format));
    return 0;
  } catch (err) {
    if (err instanceof FilterSyntaxError) {
      io.stderr.write(`ledger: invalid --where expression: ${err.message}\n`);
      return 2;
    }
    if (err instanceof InputError || err instanceof ReportError) {
      io.stderr.write(`ledger: ${err.message}\n`);
      return 1;
    }
    if (err && err.code === 'ENOENT') {
      io.stderr.write(`ledger: no such file: ${opts.file}\n`);
      return 1;
    }
    throw err;
  }
}
