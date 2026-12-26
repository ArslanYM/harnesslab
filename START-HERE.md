# Start here

harnesslab v1.0 works end to end: the agent loop, sandboxed tools, hidden-test grading, the bench runner, statistics, report, export and website. Real runs pass (for example `date-off-by-one` on deepseek-flash, 9 steps, about half a cent), and the website replays one of them.

## Learn the concepts (2–3 minutes each)

Read [`docs/guides/`](docs/guides/README.md) in order. Start with [the agent loop](docs/guides/01-the-agent-loop.md).

## Try it

```bash
npm install
cp .env.example .env                              # put your key in HARNESSLAB_API_KEY
npm test                                          # all green
npm run harnesslab -- check-tasks                 # 48/48 fixtures valid
npm run harnesslab -- run --task date-off-by-one  # one live run, about half a cent
npm run harnesslab -- bench --dry-run             # the full plan and cost; spends nothing
```

## Roadmap

1. ~~**Pilot gate.**~~ Done: failed on the easy tasks (ceiling effect), see `DECISIONS.md` D3.
2. ~~**Harder tasks.**~~ Done: 48 tasks, calibrated, see D4.
3. ~~**Launch v1.**~~ The tool, website and docs, without published results (D5).
4. **Second gate (about $1).** `full` vs `baseline` on the discriminating hard tasks. If no Δ has a CI that excludes 0, rethink before spending more.
5. **Full bench (about $10–15).** 48 tasks × 6 configs × k=3 on deepseek-flash, then fill in the README Results section and swap the website's sample numbers for real ones.
6. **Later:** more models (other cheap providers), a step-budget switch, a Linux sandbox (container).

## Known limits

All findings from the adversarial reviews are fixed and covered by tests. What's left is documented in the README's Safety section:

- A process that both scrubs its environment and leaves its run directory can outlive its command. It is still sandboxed, with no writes and no network. Real containment needs a container or a dedicated user.
- An agent that deliberately monkey-patches `assert` could fool the grader. Traces show it, but nothing detects it automatically.
- Linux and Windows have no sandbox yet, so `run` and `bench` refuse to start there unless you opt in.
