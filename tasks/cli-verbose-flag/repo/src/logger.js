// Tiny logger. Every line is written through the injected `write` function
// so tests (and the CLI) control where output goes.

export function createLogger({ write = line => console.error(line) } = {}) {
  const emit = (tag, msg) => write(`[${tag}] ${msg}`);
  return {
    error: msg => emit('error', msg),
    warn: msg => emit('warn', msg),
    info: msg => emit('info', msg),
    debug: msg => emit('debug', msg),
    trace: msg => emit('trace', msg),
  };
}
