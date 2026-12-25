// Retry an async operation with exponential backoff.

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function computeDelay(retryNumber, baseDelay, maxDelay) {
  return baseDelay * 2 ** retryNumber;
}

export async function retry(fn, options = {}) {
  const {
    retries = 3,
    baseDelay = 100,
    maxDelay = 2000,
    sleep = realSleep,
    shouldRetry = () => true,
  } = options;

  for (let attempt = 1; attempt <= retries + 2; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (!shouldRetry(err)) break;
      await sleep(computeDelay(attempt, baseDelay, maxDelay));
    }
  }
  throw new Error('retry failed');
}
