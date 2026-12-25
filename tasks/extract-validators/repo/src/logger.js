// Request logger. Collects lines in memory so tests can inspect them.
export function createLogger() {
  const lines = [];
  return {
    info(msg) { lines.push(`INFO ${msg}`); },
    warn(msg) { lines.push(`WARN ${msg}`); },
    lines() { return [...lines]; },
  };
}
