// Deterministic job id generator.
export function createIdGenerator(prefix = 'job') {
  let n = 0;
  return () => `${prefix}-${++n}`;
}
