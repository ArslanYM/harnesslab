// Exponential backoff schedule for failed jobs (in milliseconds).
export function backoffDelays(baseMs, attempts, capMs = Infinity) {
  const out = [];
  for (let i = 0; i < attempts; i++) {
    out.push(Math.min(baseMs * 2 ** i, capMs));
  }
  return out;
}
