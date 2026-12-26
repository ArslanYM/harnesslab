// Argument parsing for `qstat`.
import { STATS } from './stats.js';

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const UNITS = ['number', 'bytes', 'duration'];

export const USAGE = `usage: qstat --field <name> [--by <name>] [options] <file>

  --field <name>       numeric field to describe (required)
  --by <name>          group by this field
  --stats <list>       comma-separated subset of ${STATS.join(',')}
  --unit <u>           how to show values: ${UNITS.join(', ')} (default number)
  --output <fmt>       text, markdown, html, csv or json (default text)
  --border <style>     text border: none or ascii
  --limit <n>          show at most n groups
  --json               input is JSON / JSON Lines (default: by extension)
`;

export function parseArgs(argv) {
  const opts = { file: null, field: null, by: null, stats: [...STATS], unit: 'number', output: 'text', border: 'none', limit: null, json: null };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      files.push(arg);
      continue;
    }
    const [flag, inline] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = () => {
      if (inline !== undefined) return inline;
      const v = argv[++i];
      if (v === undefined) throw new UsageError(`${flag} needs a value`);
      return v;
    };
    switch (flag) {
      case '--field': opts.field = value(); break;
      case '--by': opts.by = value(); break;
      case '--stats': {
        const list = value().split(',').map(s => s.trim()).filter(Boolean);
        const bad = list.find(s => !STATS.includes(s));
        if (bad) throw new UsageError(`Unknown statistic "${bad}"`);
        if (list.length === 0) throw new UsageError('--stats needs at least one statistic');
        opts.stats = list;
        break;
      }
      case '--unit': {
        const u = value();
        if (!UNITS.includes(u)) throw new UsageError(`Unknown unit "${u}"`);
        opts.unit = u;
        break;
      }
      case '--output': opts.output = value(); break;
      case '--border': opts.border = value(); break;
      case '--limit': {
        const v = value();
        if (!/^\d+$/.test(v)) throw new UsageError('--limit must be a whole number');
        opts.limit = Number(v);
        break;
      }
      case '--json': opts.json = true; break;
      default: throw new UsageError(`Unknown option ${flag}`);
    }
  }
  if (!opts.field) throw new UsageError('--field is required');
  if (files.length !== 1) throw new UsageError('exactly one input file is required');
  opts.file = files[0];
  if (opts.json === null) opts.json = /\.(json|jsonl|ndjson)$/i.test(opts.file);
  return opts;
}
