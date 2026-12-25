// Statistics for small benchmarks. The whole point: honest uncertainty with only ~24 tasks.
import type { Interval } from '../types.ts';

// ─────────────────────────────────────────────────────────────────────────────
// AUTHOR TASK 10: wilson(). You write this one. ~8 lines.
//
// The Wilson score interval: a 95% confidence interval for a success rate,
// given `successes` out of `n` trials. Better than "p ± 1.96·sqrt(p(1-p)/n)"
// because it never goes below 0 or above 1, and it behaves well at p = 0 or 1.
//
//   p      = successes / n
//   z      = 1.96                       (95%)
//   denom  = 1 + z²/n
//   centre = (p + z²/(2n)) / denom
//   half   = z · sqrt( p(1-p)/n + z²/(4n²) ) / denom
//   interval = [centre − half, centre + half]
//
// STEP 1: if n === 0, return { mean: 0, lo: 0, hi: 1 } (we know nothing).
// STEP 2: compute p, denom, centre, half (Math.sqrt, z * z).
// STEP 3: return { mean: p, lo: centre - half, hi: centre + half }.
//         Clamp lo to ≥ 0 and hi to ≤ 1 (Math.max / Math.min) for float safety.
// Run:  npx vitest run tests/stats.test.ts
// ─────────────────────────────────────────────────────────────────────────────
export function wilson(successes: number, n: number, z = 1.96): Interval {
  void successes; void n; void z;
  throw new Error('not implemented yet: AUTHOR Task 10');
}

/** mulberry32: a tiny seeded PRNG, so bootstrap results are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
function percentile(sorted: number[], q: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i]!;
}

/**
 * Cluster bootstrap over TASKS: resample whole tasks (keeping their k trials together),
 * so correlated trials don't masquerade as independent evidence.
 */
export function clusterBootstrap(byTask: number[][], iters = 2000, seed = 1): Interval {
  // Each task counts once: its pass rate is the mean of its trials. Tasks with no trials are skipped.
  const rates = byTask.filter(t => t.length > 0).map(mean);
  if (rates.length === 0) return { mean: 0, lo: 0, hi: 1 };
  const rand = rng(seed);
  const stats: number[] = [];
  for (let i = 0; i < iters; i++) {
    let sum = 0;
    for (let j = 0; j < rates.length; j++) sum += rates[Math.floor(rand() * rates.length)]!;
    stats.push(sum / rates.length);
  }
  stats.sort((a, b) => a - b);
  return { mean: mean(rates), lo: percentile(stats, 0.025), hi: percentile(stats, 0.975) };
}

/** pass^k: the share of tasks where EVERY trial passed (reliability, not luck). A task with fewer than k trials can't qualify. */
export function passHatK(byTask: number[][], k = 1): number {
  if (byTask.length === 0) return 0;
  return byTask.filter(t => t.length >= Math.max(1, k) && t.every(x => x === 1)).length / byTask.length;
}

/** Paired difference a − b, per task (same task index = same task), bootstrapped over tasks. */
export function pairedDelta(a: number[][], b: number[][], iters = 2000, seed = 1): Interval {
  if (a.length !== b.length) throw new Error(`pairedDelta needs the same tasks on both sides (${a.length} vs ${b.length})`);
  const n = a.length;
  const diffs = Array.from({ length: n }, (_, i) => mean(a[i]!) - mean(b[i]!));
  if (n === 0) return { mean: 0, lo: 0, hi: 0 };
  const rand = rng(seed);
  const stats: number[] = [];
  for (let i = 0; i < iters; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += diffs[Math.floor(rand() * n)]!;
    stats.push(s / n);
  }
  stats.sort((x, y) => x - y);
  return { mean: mean(diffs), lo: percentile(stats, 0.025), hi: percentile(stats, 0.975) };
}
