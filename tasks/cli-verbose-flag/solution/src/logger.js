// Tiny logger. Every line is written through the injected `write` function
// so tests (and the CLI) control where output goes.

export function resolveLevel({ verbose = 0, quiet = false } = {}) {
  if (quiet) return -1;
  return Math.min(verbose, 2);
}

export function createLogger({ level = 0, write = line => console.error(line) } = {}) {
  const emit = (min, tag) => msg => {
    if (level >= min) write(`[${tag}] ${msg}`);
  };
  return {
    error: msg => write(`[error] ${msg}`),
    warn: emit(0, 'warn'),
    info: emit(0, 'info'),
    debug: emit(1, 'debug'),
    trace: emit(2, 'trace'),
  };
}
