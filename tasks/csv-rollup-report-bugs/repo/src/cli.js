// The `rollup` command. All I/O is injected so it can run in tests without touching disk.
import { parseArgs, UsageError, USAGE } from './args.js';
import { CsvError } from './csv.js';
import { JsonInputError } from './json.js';
import { loadRecords } from './load.js';
import { buildReport, ReportError } from './report.js';
import { render } from './format.js';

/**
 * Run the CLI.
 * @param {string[]} argv arguments after the script name
 * @param {{ readFile: (path: string) => string, stdin?: string, stdout: { write(s: string): void }, stderr: { write(s: string): void } }} io
 * @returns {number} exit code: 0 ok, 1 bad input data, 2 usage error
 */
export function run(argv, io) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr.write(`rollup: ${err.message}\n\n${USAGE}`);
      return 2;
    }
    throw err;
  }
  if (opts.help) {
    io.stdout.write(USAGE);
    return 0;
  }

  let text;
  try {
    text = opts.input === '-' ? io.stdin ?? '' : io.readFile(opts.input);
  } catch (err) {
    io.stderr.write(`rollup: cannot read ${opts.input}: ${err.message}\n`);
    return 1;
  }

  try {
    const data = loadRecords(text, {
      path: opts.input === '-' ? null : opts.input,
      format: opts.format,
      delimiter: opts.delimiter,
    });
    const report = buildReport(data, {
      groupBy: opts.groupBy,
      metrics: opts.metrics,
      sort: opts.sort,
      limit: opts.limit,
    });
    io.stdout.write(render(report, opts.output, { decimals: opts.decimals, delimiter: opts.delimiter }));
    return 0;
  } catch (err) {
    if (err instanceof CsvError || err instanceof JsonInputError || err instanceof ReportError) {
      io.stderr.write(`rollup: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
}
