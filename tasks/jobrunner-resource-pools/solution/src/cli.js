// Command line front end:
//
//   jobrunner [--concurrency <n>] [--pool <name>=<limit>]... [--format text|json] [--timeline] <spec-file>
//
// main(argv, io) never touches process.* directly so it can be tested: `io` provides
// readFile(path) -> string, and stdout/stderr objects with a write(string) method.
//
// Exit codes: 0 every job succeeded, 1 some job failed or was skipped,
//             2 usage error or invalid spec (message printed to stderr as "error: <message>").

import { parseSpec } from './spec.js';
import { runSchedule } from './scheduler.js';
import { formatReport, formatTimeline } from './report.js';
import { JobSpecError, CycleError, SchedulerError } from './errors.js';

export const USAGE = 'usage: jobrunner [--concurrency <n>] [--pool <name>=<limit>]... [--format text|json] [--timeline] <spec-file>';

class UsageError extends Error {}

/** Parse argv (without node and script) into options. Throws UsageError. */
export function parseArgs(argv) {
  const opts = { concurrency: null, pools: {}, format: 'text', timeline: false, file: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new UsageError(`${arg} needs a value`);
      return argv[++i];
    };
    switch (arg) {
      case '--concurrency': {
        const v = value();
        if (!/^\d+$/.test(v) || Number(v) < 1) throw new UsageError(`invalid --concurrency value "${v}"`);
        opts.concurrency = Number(v);
        break;
      }
      case '--pool': {
        const v = value();
        const m = /^([A-Za-z][\w.-]*)=(\d+)$/.exec(v);
        if (!m || Number(m[2]) < 1) throw new UsageError(`invalid --pool value "${v}"`);
        opts.pools[m[1]] = Number(m[2]);
        break;
      }
      case '--format': {
        const v = value();
        if (v !== 'text' && v !== 'json') throw new UsageError(`invalid --format value "${v}"`);
        opts.format = v;
        break;
      }
      case '--timeline':
        opts.timeline = true;
        break;
      default:
        if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`);
        if (opts.file !== null) throw new UsageError('only one spec file may be given');
        opts.file = arg;
    }
  }
  if (opts.file === null) throw new UsageError('missing spec file');
  return opts;
}

export function main(argv, io) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    io.stderr.write(`error: ${err.message}\n${USAGE}\n`);
    return 2;
  }

  let result;
  try {
    const spec = parseSpec(io.readFile(opts.file));
    const concurrency = opts.concurrency ?? spec.concurrency ?? 1;
    const pools = { ...spec.pools, ...opts.pools };
    result = runSchedule(spec.jobs, { concurrency, pools });
  } catch (err) {
    if (err instanceof JobSpecError || err instanceof CycleError || err instanceof SchedulerError) {
      io.stderr.write(`error: ${err.message}\n`);
      return 2;
    }
    throw err;
  }

  if (opts.format === 'json') {
    io.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    io.stdout.write(formatReport(result));
    if (opts.timeline) io.stdout.write('\n' + formatTimeline(result));
  }
  return result.jobs.every((j) => j.status === 'succeeded') ? 0 : 1;
}
