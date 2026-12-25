// Retry helper for flaky jobs. Synchronous; the caller supplies the attempt fn.
export function retry(fn, { attempts = 3 } = {}) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      return fn(i);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}
