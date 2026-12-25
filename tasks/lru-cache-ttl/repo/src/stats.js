// Hit/miss counters for dashboards. Not used by the cache itself.
export function createStats() {
  let hits = 0;
  let misses = 0;
  return {
    hit() { hits++; },
    miss() { misses++; },
    ratio() { return hits + misses === 0 ? 0 : hits / (hits + misses); },
  };
}
