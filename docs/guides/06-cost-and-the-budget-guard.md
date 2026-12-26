# 6. What a run costs, and the budget guard

*2-minute read · code: `src/model.ts` (costOf), `src/runner/bench.ts`*

## Tokens are the bill

Providers charge per million tokens (about ¾ of a word each), at three prices:

| deepseek-flash (peak) | per 1M tokens |
|---|---|
| input, **cache hit** | $0.006 |
| input, cache miss | $0.30 |
| output | $1.20 |

The model is stateless, so every step resends the whole conversation ([guide 1](01-the-agent-loop.md)). Most of each request is the *same prefix* as last time, and the provider caches it: 50× cheaper. That's why the smoke run read 34k tokens and still cost half a cent.

## The estimate before you spend

`bench --dry-run` multiplies the matrix (tasks × models × configs × k) by a typical run of about 80k tokens. The default bench is 864 runs, about **$8.63**. Harder tasks take more steps than the typical run, so a real bench can cost more than the estimate; the guard below is what keeps that safe. Thinking models write roughly 3× more output, so the estimate weights them more heavily.

## The guard while running

`--max-usd` (default $10) is a hard ceiling for the **whole** bench, including earlier sessions if you resume.

- **Before starting:** if what's already spent plus the estimate goes over the ceiling, nothing runs.
- **Slow start:** we only learn what a run really costs when it finishes. So the first run goes alone, and only then do the other workers join in.
- **Reservations:** before starting a run, the guard counts what's spent **plus every run still in flight** at the real average cost. If that would pass the ceiling, it stops dispatching.

If it stops early, the report still covers the finished runs, and re-running the same command with a higher `--max-usd` picks up where it left off.

## Errors are not results

If the API is down or the key is wrong, runs fail for reasons that have nothing to do with the model. Those runs are recorded as `error`, left out of pass rates, and retried when you resume. After 5 errors in a row the bench stops, so a dead key doesn't burn through all 864 cells.
