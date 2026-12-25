// Milliseconds per duration unit, largest first.
export const UNIT_MS = Object.freeze({
  d: 86_400_000,
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
  ms: 1,
});

export const UNIT_ORDER = Object.freeze(['d', 'h', 'm', 's', 'ms']);
