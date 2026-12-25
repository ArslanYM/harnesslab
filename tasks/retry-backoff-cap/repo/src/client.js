import { retry } from './retry.js';

function isRetryable(err) {
  return err.status === undefined || err.status >= 500;
}

// request: async () => body. Throws errors with an optional numeric `status`.
export function fetchJson(request, options = {}) {
  return retry(() => request(), { ...options, shouldRetry: isRetryable });
}
