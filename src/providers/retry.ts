// One retry policy for every transport.

export interface RetryOptions {
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

function isRetryable(err: any): boolean {
  const status = err?.status;
  if (typeof status === 'number') return status === 408 || status === 409 || status === 429 || status >= 500;
  // No HTTP status: a network error, timeout or reset is worth retrying; a bug in our code is not.
  return !(err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError || err instanceof RangeError);
}

/** Seconds from a Retry-After header (plain object or Headers), if the server sent one. */
function retryAfterMs(err: any): number | undefined {
  const h = err?.headers;
  const raw = typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after'];
  const secs = Number(raw);
  return raw != null && Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 120) * 1000 : undefined;
}

/** Exponential backoff with jitter, capped at 30s; the server's Retry-After wins when it asks for longer. */
function backoffMs(attempt: number, err: unknown): number {
  const exp = Math.min(30_000, 500 * 2 ** attempt);
  const jittered = exp + Math.floor(Math.random() * exp * 0.25);
  return Math.max(jittered, retryAfterMs(err) ?? 0);
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export async function withRetry<T>(call: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const maxRetries = opts.maxRetries ?? 7; // ≈ 1 min of backoff before a run gives up
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      if (attempt >= maxRetries || !isRetryable(err)) throw err;
      await sleep(backoffMs(attempt, err));
    }
  }
}
