# Start here

harnesslab works end to end: the agent loop, sandboxed tools, hidden-test grading, the bench runner, statistics, report, export and website. The first real runs pass (`date-off-by-one` and `money-rounding` on deepseek-flash, each about half a cent).

## Learn the concepts (2–3 minutes each)

Read [`docs/guides/`](docs/guides/README.md) in order. Start with [the agent loop](docs/guides/01-the-agent-loop.md).

## Try it

```bash
npm install
cp .env.example .env                              # put your key in HARNESSLAB_API_KEY
npm test                                          # all green
npm run harnesslab -- check-tasks                 # 24/24 fixtures valid
npm run harnesslab -- run --task date-off-by-one  # one live run, about half a cent
npm run harnesslab -- bench --dry-run             # the full plan and cost; spends nothing
```

## Roadmap

1. **Pilot gate (about $1).** Run `full` vs `baseline` on 8 tasks with k=5. If no switch's Δ has a CI that excludes 0, rethink the tasks before spending more. The result goes in `DECISIONS.md`.
2. **Full bench (about $4.31).** 24 tasks × 6 configs × k=3 on deepseek-flash.
3. **Results.** Fill in the README Results section and write the "reading the results" guide. Only claim "+N points from flags" if the CIs support it.
4. **Website.** Deploy once it shows real numbers.
5. **Later:** more models (a thinking row, other cheap providers), more tasks (target 40), a Linux sandbox (container).

## Known limits

All findings from both adversarial reviews are fixed and covered by tests. What's left is documented in the README's Safety section:

- A process that both scrubs its environment and leaves its run directory can outlive its command. It is still sandboxed, with no writes and no network. Real containment needs a container or a dedicated user.
- An agent that deliberately monkey-patches `assert` could fool the grader. Traces show it, but nothing detects it automatically.
- Linux has no sandbox yet.
