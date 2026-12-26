# 7. Reading results, and the ceiling effect

*2-minute read · real data: [`DECISIONS.md`](../../DECISIONS.md) D3 and D4*

## The pilot, in one table

| config | pass@1 [95% CI] | Δ vs full | $/task |
|---|---|---|---|
| full | 90% [75–100] | — | $0.0101 |
| baseline | 93% [78–100] | +2 [0, +7] | $0.0076 |

How to read it, left to right:

1. **pass@1 90% [75–100]:** on average, a run passes 90% of the time. With 8 tasks the true rate could be anywhere from 75% to 100%.
2. **Δ +2 [0, +7]:** baseline did 2 points *better* than full, but the interval touches 0. That's no evidence of a difference.
3. **$/task:** baseline was 25% cheaper. It took fewer steps and sent fewer tokens.

## The ceiling effect

Look at the per-task table: **7 of 8 tasks passed 5 out of 5 under both configs.** When nearly everything passes, nothing can do better, so every switch looks useless. That says the test is too easy, not that the switches don't matter.

It's like measuring which running shoes are fastest by timing a 10-metre walk. Everyone "finishes", so the shoes look identical.

A useful benchmark needs **headroom**: the best config should pass something like 30–70% of the time, leaving room both to improve and to break.

## Why we ran a pilot first

The pilot cost $0.71 and caught this before we spent about $4 on a full bench of those easy tasks, which would have produced a big, expensive, flat table. A pilot gate is a cheap experiment whose job is to tell you whether the expensive one is worth running.

## What it *did* tell us

- **For this model on easy tasks, the extras cost money and buy nothing.** That's a legitimate profiler answer: "turn them off, save 25%".
- **The harness itself had bugs** that only real runs could reveal: false "contamination" flags and a word filter blocking honest commands. Both are fixed. Real data is the best test of the test.

## How to make a benchmark discriminating

- **Harder tasks:** several files, bigger codebases, edge cases the visible tests don't cover. Test feedback only helps if there's something to learn from it.
- **A weaker model:** harness effects are biggest for models near the edge of their ability.
- **A tighter step budget:** when steps are scarce, wasted ones (a bad edit, broken JSON) start to cost passes.
