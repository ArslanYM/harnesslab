// Tiny leveled logger (not involved in retries).
const LEVELS = ['debug', 'info', 'warn', 'error'];

export function createLogger(minLevel = 'info', sink = console.log) {
  const min = LEVELS.indexOf(minLevel);
  const log = {};
  for (const level of LEVELS) {
    log[level] = msg => {
      if (LEVELS.indexOf(level) >= min) sink(`[${level}] ${msg}`);
    };
  }
  return log;
}
