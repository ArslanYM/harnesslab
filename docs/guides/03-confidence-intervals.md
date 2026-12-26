# 3. Honest numbers: confidence intervals

*3-minute read · code: `src/report/stats.ts`*

## The problem

A config passed 8 of 10 runs. Is it an "80% config"? With only 10 tries, the true rate could plausibly be anywhere from about 50% to 95%. If another config scored 70%, you **can't** say the first one is better. The gap is smaller than the noise.

A **95% confidence interval** is the range of believable true values. Every pass rate harnesslab reports comes with one, like `62% [47–74]`.

## Wilson: the simple interval

For "s successes out of n", the textbook formula `p ± 1.96·√(p(1−p)/n)` breaks at the edges. 10/10 gives "100% ± 0%", which is absurdly confident. The **Wilson interval** fixes that: it never leaves 0–100%, and for 10/10 it gives roughly **[72%–100%]**.

## Why Wilson isn't enough here: correlated trials

We run each task 3 times (k=3). Those 3 runs aren't independent: an easy task passes all three, and a hard one fails all three. Wilson treats 48 tasks × 3 runs as 144 separate pieces of evidence, but it's closer to 48. So Wilson is **too narrow**: it claims more certainty than we have.

## The fix: a cluster bootstrap

The idea is to pretend we ran a different random set of tasks, many times over:

1. Pick 48 tasks *at random, with repeats allowed* from our 48 (some appear twice, some not at all). Keep each task's 3 runs together.
2. Compute the pass rate of that pretend benchmark.
3. Repeat 2,000 times, sort the results, and take the 2.5th and 97.5th percentiles. That's the interval.

Resampling whole **tasks** is what makes it honest. The report shows both intervals side by side, so you can see how much wider the honest one is.

## Comparing two configs: the paired delta

"Does turning off test feedback hurt?" We compare `no-feedback` with `full` **task by task** (the same task, two configs), then bootstrap the differences. Pairing cancels out task difficulty, so a real effect shows up with fewer tasks.

How to read it:
- `Δ −20pp [−28, −12]`: the whole interval is below 0, so test feedback **clearly helps**.
- `Δ −5pp [−14, +3]`: the interval crosses 0, so there's **no evidence either way**. It's not "no effect", just not enough data.

In the terminal, a Δ is only coloured when its interval excludes 0.

## pass^k: reliability

**pass@1** is the average pass rate. **pass^k** is the share of tasks solved in *all* k runs. A config with 60% pass@1 but 20% pass^3 is a coin-flipper, which is bad news if you rely on it daily.
