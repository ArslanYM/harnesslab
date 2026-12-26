// Retry backoff policies. A policy is parsed once from its text form and then asked
// for the delay (in simulated milliseconds) before retry number `attempt`.
//
//   none                     no delay
//   fixed:<ms>               always <ms>
//   linear:<ms>              <ms> * attempt
//   exp:<base>[:<factor>[:<max>]]
//                            base * factor^(attempt - 1), capped at max (factor defaults to 2)

const NUMBER = /^\d+(\.\d+)?$/;

function num(text, original) {
  if (!NUMBER.test(text)) throw new Error(`invalid backoff "${original}"`);
  return Number(text);
}

export const NO_BACKOFF = Object.freeze({ kind: 'none' });

/** Parse a backoff policy string. Throws Error(`invalid backoff "<text>"`) on bad input. */
export function parseBackoff(text) {
  if (text === undefined || text === null || text === '' || text === 'none') return NO_BACKOFF;
  const parts = String(text).split(':');
  const kind = parts[0];
  switch (kind) {
    case 'fixed':
    case 'linear': {
      if (parts.length !== 2) throw new Error(`invalid backoff "${text}"`);
      return Object.freeze({ kind, ms: num(parts[1], text) });
    }
    case 'exp': {
      if (parts.length < 2 || parts.length > 4) throw new Error(`invalid backoff "${text}"`);
      const base = num(parts[1], text);
      const factor = parts.length > 2 ? num(parts[2], text) : 2;
      const max = parts.length > 3 ? num(parts[3], text) : Infinity;
      if (factor < 1) throw new Error(`invalid backoff "${text}"`);
      return Object.freeze({ kind, base, factor, max });
    }
    default:
      throw new Error(`invalid backoff "${text}"`);
  }
}

/** Delay before retry number `attempt` (1 = the retry after the first failed attempt). */
export function computeDelay(policy, attempt) {
  if (!Number.isInteger(attempt) || attempt < 1) throw new RangeError(`attempt must be a positive integer, got ${attempt}`);
  switch (policy.kind) {
    case 'none':
      return 0;
    case 'fixed':
      return policy.ms;
    case 'linear':
      return policy.ms * attempt;
    case 'exp':
      return Math.min(policy.max, policy.base * policy.factor ** (attempt - 1));
    default:
      throw new Error(`unknown backoff kind "${policy.kind}"`);
  }
}

/** Human-readable form, the inverse of parseBackoff. */
export function describeBackoff(policy) {
  switch (policy.kind) {
    case 'none':
      return 'none';
    case 'fixed':
    case 'linear':
      return `${policy.kind}:${policy.ms}`;
    case 'exp': {
      let s = `exp:${policy.base}:${policy.factor}`;
      if (policy.max !== Infinity) s += `:${policy.max}`;
      return s;
    }
    default:
      return policy.kind;
  }
}
