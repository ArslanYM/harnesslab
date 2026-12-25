import { describe, it, expect } from 'vitest';
import { wilson, rng, clusterBootstrap, passHatK, pairedDelta } from '../src/report/stats.ts';

describe('wilson (AUTHOR Task 10)', () => {
  it('wilson(8, 10) ≈ 0.8 [0.490, 0.943]', () => {
    const w = wilson(8, 10);
    expect(w.mean).toBeCloseTo(0.8, 3);
    expect(w.lo).toBeCloseTo(0.490, 3);
    expect(w.hi).toBeCloseTo(0.943, 3);
  });
  it('wilson(0, 10) has lo = 0 and hi > 0', () => {
    const w = wilson(0, 10);
    expect(w.lo).toBeCloseTo(0, 10);
    expect(w.hi).toBeGreaterThan(0.2);
  });
  it('wilson(10, 10) has hi = 1', () => expect(wilson(10, 10).hi).toBeCloseTo(1, 10));
  it('n = 0 → {mean 0, lo 0, hi 1}', () => expect(wilson(0, 0)).toEqual({ mean: 0, lo: 0, hi: 1 }));
});

describe('rng', () => {
  it('is deterministic per seed and in [0, 1)', () => {
    const a = rng(42), b = rng(42);
    const xs = Array.from({ length: 5 }, () => a());
    expect(Array.from({ length: 5 }, () => b())).toEqual(xs);
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
    expect(rng(1)()).not.toBe(rng(2)());
  });
});

describe('clusterBootstrap', () => {
  it('all ones → {1, 1, 1}', () => expect(clusterBootstrap([[1, 1, 1], [1, 1, 1]])).toEqual({ mean: 1, lo: 1, hi: 1 }));
  it('mean is the average of per-task pass rates', () => {
    expect(clusterBootstrap([[1, 0, 0], [1, 1, 1]]).mean).toBeCloseTo(4 / 6, 10);
  });
  it('weights every task equally even when trial counts differ', () => {
    // task 1: 0/1, task 2: 3/3 → per-task mean 0.5 (a trial-weighted mean would say 0.75)
    expect(clusterBootstrap([[0], [1, 1, 1]]).mean).toBeCloseTo(0.5, 10);
  });
  it('is deterministic for a seed', () => {
    const data = [[1, 0, 1], [0, 0, 0], [1, 1, 1], [0, 1, 0]];
    expect(clusterBootstrap(data, 500, 7)).toEqual(clusterBootstrap(data, 500, 7));
  });
  it('is WIDER than the naive Wilson interval when trials within a task are perfectly correlated', () => {
    // 12 tasks: 6 always pass, 6 always fail. Naive Wilson treats this as 36 independent trials.
    const data = [...Array(6).fill([1, 1, 1]), ...Array(6).fill([0, 0, 0])];
    const c = clusterBootstrap(data, 4000, 1);
    // Naive interval width for 18/36 ≈ 0.31. Correlated trials carry less information → wider.
    expect(c.hi - c.lo).toBeGreaterThan(0.4);
  });
  it('empty input → {0, 0, 1}', () => expect(clusterBootstrap([])).toEqual({ mean: 0, lo: 0, hi: 1 }));
});

describe('passHatK', () => {
  it('fraction of tasks where every trial passed', () => expect(passHatK([[1, 1, 1], [1, 0, 1]])).toBe(0.5));
  it('empty → 0', () => expect(passHatK([])).toBe(0));
  it('a task with fewer than k trials does not count as reliable', () => expect(passHatK([[1], [1, 1, 1]], 3)).toBe(0.5));
});

describe('pairedDelta', () => {
  it('throws when the two sides have different task counts (they must be aligned)', () => {
    expect(() => pairedDelta([[1], [0]], [[1]])).toThrow(/same tasks/);
  });
  it('identical configs → mean 0', () => {
    const a = [[1, 0, 1], [0, 0, 1], [1, 1, 1]];
    expect(pairedDelta(a, a).mean).toBe(0);
  });
  it('a consistently better config → positive delta whose CI excludes 0', () => {
    const a = Array(12).fill([1, 1, 1]);
    const b = Array(12).fill([0, 0, 1]);
    const d = pairedDelta(a, b, 2000, 3);
    expect(d.mean).toBeCloseTo(2 / 3, 10);
    expect(d.lo).toBeGreaterThan(0);
  });
});
