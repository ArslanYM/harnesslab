// Retry an async operation with exponential backoff.

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function computeDelay(retryNumber, baseDelay, maxDelay) {
  return Math.min(baseDelay * 2 ** (retryNumber - 1), maxDelay);
}

export async function retry(fn, options = {}) {
  const {
    retries = 3,
    baseDelay = 100,
    maxDelay = 2000,
    sleep = realSleep,
    shouldRetry = () => true,
  } = options;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt > retries || !shouldRetry(err)) throw err;
      await sleep(computeDelay(attempt, baseDelay, maxDelay));
    }
  }
}
