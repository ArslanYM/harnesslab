# Start here

harnesslab v1.1 works end to end and installs from npm (`npx @arslanym/harnesslab`): the agent loop, sandboxed tools, hidden-test grading, the bench runner, statistics, report, export and website. Real runs pass (for example `date-off-by-one` on deepseek-flash, 9 steps, about half a cent), and the website replays one of them.

## Learn the concepts (2–3 minutes each)

Read [`docs/guides/`](docs/guides/README.md) in order. Start with [the agent loop](docs/guides/01-the-agent-loop.md).

## Try it

From any folder, no clone needed (the package ships the 48 task fixtures; `runs/` and `.env` live in the folder you run from):

```bash
export HARNESSLAB_API_KEY=sk-...                  # or a .env with HARNESSLAB_API_KEY=... in this folder
npx @arslanym/harnesslab check-tasks                        # 48/48 fixtures valid
npx @arslanym/harnesslab run --task date-off-by-one         # one live run, about half a cent
npx @arslanym/harnesslab bench --dry-run                    # the full plan and cost; spends nothing
```

From a checkout, for working on harnesslab itself:

```bash
npm install
cp .env.example .env                              # put your key in HARNESSLAB_API_KEY
npm test                                          # all green
npm run harnesslab -- check-tasks                 # same commands, run from the TypeScript source
npm run build && npm pack --dry-run               # the bundle and exactly what npm would publish
```

## Roadmap

1. ~~**Pilot gate.**~~ Done: failed on the easy tasks (ceiling effect), see `DECISIONS.md` D3.
2. ~~**Harder tasks.**~~ Done: 48 tasks, calibrated, see D4.
3. ~~**Launch v1.**~~ The tool, website and docs, without published results (D5).
4. ~~**npm package (v1.1).**~~ `npx @arslanym/harnesslab` (D6).
5. ~~**Second gate.**~~ Skipped: the full bench answered it directly.
6. ~~**Full bench.**~~ Done: 864 runs, $10.43. Test feedback is worth 9 points, and the plan tool is worth nothing (D7, `results/v1-full/`).
7. **Next:** the deepseek-flash-think and deepseek-v4-pro rows (about $10–30 each).
8. **Later:** more models (other cheap providers), a step-budget switch, a Linux sandbox (container).

## Known limits

All findings from the adversarial reviews are fixed and covered by tests. What's left is documented in the README's Safety section:

- A process that both scrubs its environment and leaves its run directory can outlive its command. It is still sandboxed, with no writes and no network. Real containment needs a container or a dedicated user.
- An agent that deliberately monkey-patches `assert` could fool the grader. Traces show it, but nothing detects it automatically.
- Linux and Windows have no sandbox yet, so `run` and `bench` refuse to start there unless you opt in.
