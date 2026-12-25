// Exponential backoff schedule used by the outbound HTTP client (not by the handler).
export function backoffDelays(attempts, baseMs = 100, maxMs = 5000) {
  const out = [];
  for (let i = 0; i < attempts; i++) out.push(Math.min(maxMs, baseMs * 2 ** i));
  return out;
}
