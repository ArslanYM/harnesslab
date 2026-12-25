import { parseArgs } from './args.js';
import { createLogger, resolveLevel } from './logger.js';

// Runs the CLI and returns an exit code. Never calls process.exit itself.
export function run(argv, { write } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    createLogger({ write }).error(err.message);
    return 2;
  }
  const log = createLogger({ write, level: resolveLevel(args) });
  if (args.help || args.command === null) {
    log.info('usage: tiny <build|clean> [-o dir]');
    return 0;
  }
  const out = args.output ?? 'dist';
  if (args.command === 'build') {
    log.debug(`output directory: ${out}`);
    log.trace(`positionals: ${JSON.stringify(args.positionals)}`);
    log.info(`built to ${out}`);
    return 0;
  }
  if (args.command === 'clean') {
    log.warn(`removing ${out}`);
    log.info('clean done');
    return 0;
  }
  log.error(`unknown command: ${args.command}`);
  return 1;
}
