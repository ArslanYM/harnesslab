// Minimal argv parser for the `tiny` CLI.
// parseArgs(['build', '-o', 'dist']) -> { command: 'build', positionals: [], help: false, output: 'dist' }

export function parseArgs(argv) {
  const result = { command: null, positionals: [], help: false, output: null };
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--') {
      result.positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg === '--output' || arg === '-o') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      result.output = value;
      i++;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (result.command === null) {
      result.command = arg;
    } else {
      result.positionals.push(arg);
    }
    i++;
  }
  return result;
}
