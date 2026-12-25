// Console logger with level filtering. Unrelated to the event system.
const LEVELS = ['debug', 'info', 'warn', 'error'];

export function createLogger(minLevel = 'info', sink = console) {
  const min = LEVELS.indexOf(minLevel);
  const log = {};
  for (const level of LEVELS) {
    log[level] = (...args) => {
      if (LEVELS.indexOf(level) >= min) sink[level === 'debug' ? 'log' : level](`[${level}]`, ...args);
    };
  }
  return log;
}
