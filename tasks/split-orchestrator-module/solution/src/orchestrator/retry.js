// Retry policies: defaults, validation and backoff.

import { GraphError } from './errors.js';

export const DEFAULT_RETRY = Object.freeze({
  attempts: 1,
  delay: 0,
  factor: 2,
  maxDelay: Infinity,
  retryOn: () => true,
});

const isNonNegative = (n) => typeof n === 'number' && !Number.isNaN(n) && n >= 0;

/** Fill in defaults and validate a retry option object. Throws GraphError naming the task. */
export function normalizeRetry(options, taskName) {
  if (options === undefined || options === null) return DEFAULT_RETRY;
  if (typeof options !== 'object') throw new GraphError(`retry for task "${taskName}" must be an object`, taskName);
  const policy = { ...DEFAULT_RETRY, ...options };
  if (!Number.isInteger(policy.attempts) || policy.attempts < 1) {
    throw new GraphError(`retry.attempts for task "${taskName}" must be a positive integer`, taskName);
  }
  for (const key of ['delay', 'maxDelay']) {
    if (!isNonNegative(policy[key])) {
      throw new GraphError(`retry.${key} for task "${taskName}" must be a non-negative number`, taskName);
    }
  }
  if (typeof policy.factor !== 'number' || !(policy.factor >= 1)) {
    throw new GraphError(`retry.factor for task "${taskName}" must be a number >= 1`, taskName);
  }
  if (typeof policy.retryOn !== 'function') {
    throw new GraphError(`retry.retryOn for task "${taskName}" must be a function`, taskName);
  }
  return Object.freeze(policy);
}

/** Delay before the retry that follows failed attempt number `attempt` (1-based). */
export function backoffDelay(policy, attempt) {
  return Math.min(policy.maxDelay, policy.delay * policy.factor ** (attempt - 1));
}

/** Whether a failure of attempt number `attempt` with `error` should be retried. */
export function shouldRetry(policy, error, attempt) {
  if (attempt >= policy.attempts) return false;
  return Boolean(policy.retryOn(error, attempt));
}
