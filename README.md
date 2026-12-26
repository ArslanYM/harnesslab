# harnesslab

**You picked DeepSeek, Qwen or GLM to save money. harnesslab tells you which harness settings make it actually work, with error bars and $/task, then exports them to your agent.**

A coding agent is two things: the **model** and the **harness** around it (the tools, edit format, feedback loops and planning aids). Cheap models are more sensitive to the harness than frontier models are. A search-replace edit format that Claude handles cleanly can make a cheap model fail half its edits, and a model that writes slightly broken tool-call JSON can lose a run that a one-line repair would have saved.

harnesslab is a small coding agent written from scratch in TypeScript, plus a lab around it. It runs the same model on hidden-test tasks under different harness configs, then reports which switches help, with confidence intervals instead of single-run percentages.

> **Status: v0.1, in progress.** The tooling, tasks, runner, statistics, report, CLI and website are done and tested. The core agent loop is being written by hand (see [How this was built](#how-this-was-built)), and the results table below fills in after the first full bench.

---

## What it measures

Every run flips four harness switches:

| switch | values | what it changes |
|---|---|---|
| `edit` | `search-replace` · `whole` | Edit a file by replacing one unique snippet, or rewrite the whole file |
| `testFeedback` | on · off | After each edit, run the visible tests and show the model the result |
| `todo` | on · off | Give the model a `todo_write` planning tool |
| `toolRepair` | on · off | Repair malformed tool-call JSON (code fences, trailing commas, single quotes, JSON buried in prose); on failure, show the schema and an example |

The default bench runs six configs: `full` (everything on), one config per switch turned off (`no-feedback`, `no-todo`, `no-repair`, `whole-edit`), and `baseline` (everything off). Each config is compared with `full` on the same tasks.

## Results

*Pending the first full bench.* The table will show, for each model and config, pass@1 with a 95% CI, pass^k, the paired Δ vs `full`, and $/task. The website renders the same `report.json`.

## Quickstart

Needs Node 22+ and an API key for an OpenAI-compatible endpoint (DeepSeek by default).

```bash
git clone https://github.com/ArslanYM/harnesslab.git && cd harnesslab
npm install
cp .env.example .env              # then put your key in HARNESSLAB_API_KEY

npm run harnesslab -- --help
npm run harnesslab -- check-tasks                 # every fixture: hidden tests fail on repo/, pass on solution/
npm run harnesslab -- run --task date-off-by-one  # one run with a live step log
npm run harnesslab -- bench --dry-run             # plan and cost estimate; calls nothing
npm run harnesslab -- bench --k 3 --max-usd 10    # the matrix; writes runs/<bench-id>/
npm run harnesslab -- report                      # REPORT.md, report.json, and the website data
npm run harnesslab -- export --format aider --out .aider.conf.yml
npm run harnesslab -- show runs/<bench-id>/traces/<run>.jsonl
```

`bench --dry-run` prints the plan before anything is spent:

```
  ╭─────────────────────────────────────────────────────────────────────────────╮
  │  matrix   24 tasks × 1 models × 6 configs × k=3 = 432 runs                  │
  │  models   deepseek-flash                                                    │
  │  configs  full · no-feedback · no-todo · no-repair · whole-edit · baseline  │
  │  estimate ~$4.31 (peak prices) · budget $10.00 ✓                            │
  ╰─────────────────────────────────────────────────────────────────────────────╯
```

Each bench writes `results.jsonl` one line at a time, so an interrupted bench resumes where it stopped. Resuming with different settings is refused, so a table never mixes two matrices. The budget covers the whole bench, including what earlier sessions spent. The bench refuses to start if spent plus estimate is over `--max-usd`. While running, it starts with one run to learn the real per-run cost, then stops dispatching before spent plus in-flight runs would pass the budget. It also stops after 5 API/infrastructure errors in a row.

## How grading works

- **24 tasks** in 4 categories (bug fixes, small features, refactors, spec implementations), each in `tasks/<id>/`: a `repo/` the agent works in, a `hidden/` test file it never sees, and a `solution/` used only to validate the task itself.
- Each run gets a **fresh copy** of `repo/` in a temp directory. The agent sees the task prompt and the visible tests.
- After the run, the grader copies the result into a separate directory, adds the hidden tests, and runs them. **Pass means the hidden tests pass.**
- **Isolation:** the OS sandbox (see [Safety](#safety-and-limitations)) means the agent can't read `tasks/`, other runs, or the grading directory at all. File tools also refuse paths that escape the run directory, including escapes through symlinks.
- **Contamination check:** if any tool call even *tries* to reach `hidden/`, `solution/` or the tasks directory (quote tricks and JSON escapes included), the run is marked contaminated and graded as a failure.
- **Exact test counts:** a run passes only if the hidden tests exit 0 with zero failures *and* the number of passing tests matches what the reference solution scores.
- `check-tasks` proves every fixture is fair: the hidden tests must **fail** on the untouched repo and **pass** on the reference solution. `check-tasks --write-counts` records each task's hidden test count.
- **Error runs don't count:** a run that dies on an API outage or crash is kept in `results.jsonl` but left out of pass rates, and a resumed bench retries it.

## Statistics

With 24 tasks, single-run percentages mislead, so the report uses:

- **pass@1 with a cluster bootstrap over tasks** (2,000 resamples, seeded). Trials of the same task are correlated, so tasks are the unit that gets resampled. A naive Wilson interval is shown alongside for comparison; it is too narrow, and that's the point.
- **pass^k**: the share of tasks solved in *all* k trials, as a measure of reliability.
- **Paired Δ vs `full`**: the per-task difference, bootstrapped. In the terminal it is coloured only when its CI excludes 0.
- **$/task** from actual token usage, including DeepSeek's cache-hit pricing.

## Supported models

`harnesslab.config.ts` ships three DeepSeek rows: `deepseek-flash` (thinking off), `deepseek-flash-think` (thinking on) and `deepseek-v4-pro`. Any OpenAI-compatible endpoint works. Add a row with its `baseURL`, model id and prices.

## Safety and limitations

- **The agent runs shell commands on your machine, so every command is sandboxed by the OS.** On macOS, each command the agent (or its code, or the tests) runs is wrapped in `sandbox-exec` with a profile that:
  - blocks the network
  - blocks your home directory and the harnesslab checkout wherever it lives (`tasks/`, `.env`, `~/.ssh`)
  - blocks every other harnesslab run or grading directory
  - blocks **all writes outside the command's own directory**, and reading what others left in `/tmp` or the system tmpdir, so one trial (or agent code running during grading) has nowhere to stash hidden tests for another; each command gets a private `TMPDIR` inside its run directory
  - blocks inspecting other processes, the clipboard, and driving other apps (`osascript`, `open`, Apple Events)

  The command's own run directory stays open.
- **No process outlives its command.** The whole process group is killed when a command ends. Daemons that escaped the group with `setsid` are also killed, found by a per-command marker in their environment or a working directory inside the run. A process that both scrubs its environment and leaves the run directory could survive. It would still be sandboxed, with no writes and no network. Full containment needs a container.
- File tools refuse anything that isn't a regular file (a FIFO would otherwise block the harness), plus symlink escapes. There are also output caps and a denylist as a first line of defence.
- **Linux has no sandbox yet.** `bench` refuses to run without one unless you set `HARNESSLAB_NO_SANDBOX=1`, and if you do, an agent *can* read the hidden tests. Container isolation is planned.
- The API key is read from `.env` by the CLI process only. It is never placed in any environment, so tool subprocesses can't see it.
- Grading requires the exact number of passing hidden tests recorded for each task, so a module that calls `process.exit(0)` doesn't pass. An agent that deliberately monkey-patches `assert` could still fool the grader. Traces make that visible, but it isn't detected automatically.
- The tasks are small JavaScript repos. They show which harness features help a model on contained tasks; they are not SWE-bench.
- 24 tasks give wide intervals. The report says so instead of hiding it.
- The API key is redacted from traces, but don't share traces from runs you haven't reviewed.

## Related work

harnesslab doesn't claim the idea is new. The research below measures harness effects at much larger scale; harnesslab is a laptop-scale, reproducible way to ask the same question about *your* model in minutes.

- Barbaste et al., [*Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents — A Source-Code Study of Eleven Systems*](https://arxiv.org/abs/2609.00006): design patterns across Claude Code, Codex CLI, Aider, OpenHands and others.
- Lin et al., [*Agentic Harness Engineering: Observability-Driven Automatic Evolution of Coding-Agent Harnesses*](https://arxiv.org/abs/2604.25850): evolves the harness automatically and reports large Terminal-Bench gains from harness changes alone.
- Dai et al., [*Lita: Light Agent Uncovers the Agentic Coding Capabilities of LLMs*](https://arxiv.org/abs/2509.25873): a minimal agent competitive with heavier workflows.
- Gloaguen et al., [*Evaluating AGENTS.md: Are Repository-Level Context Files Helpful for Coding Agents?*](https://arxiv.org/abs/2602.11988): context files often don't help and cost more, which is a case for measuring before adding.
- [mini-swe-agent](https://github.com/SWE-agent/mini-swe-agent): a bash-only minimal agent from the SWE-agent team.
- [Aider LLM leaderboards](https://aider.chat/docs/leaderboards/): compare models and edit formats on a polyglot benchmark.

## How this was built

harnesslab was built with [Claude Code](https://claude.com/claude-code) in a deliberate teaching mode. Claude wrote the tooling, tests, fixtures, runner, statistics, terminal UI and website. **Three core pieces are written by hand**, against failing tests and step-by-step skeletons:

- `src/agent/loop.ts`: the agent loop (call the model, run tools, feed results back, stop)
- `src/agent/tools/edit-match.ts`: the search-replace edit matcher
- `wilson()` in `src/report/stats.ts`: the Wilson score interval

The design spec, the plan, the decision log and the learning notes are in the repo: `docs/superpowers/`, [`DECISIONS.md`](DECISIONS.md) and [`LEARNING.md`](LEARNING.md).

## Layout

```
src/
  agent/        loop, tools (read/bash/edit/write/todo/finish), bash guard, tool-call repair, prompt
  runner/       runOne (agent → grade → contamination → cost), bench (matrix, budget, resume, pool)
  report/       statistics, report builder, markdown and terminal renderers
  export/       Aider config export
  ui/           terminal theme and renderers (truecolor / 256 / plain, NO_COLOR aware)
  trace/        JSONL tracer with secret redaction
  tasks/        loading, run dirs, grading, fixture checks
tasks/          24 fixtures: repo/ hidden/ solution/ task.json
site/           the website (Vite + three.js), reads site/public/report.json
tests/          vitest
```

## Development

```bash
npm test            # vitest
npm run typecheck   # tsc --noEmit
cd site && npm install && npm run dev   # the website
```

## License

[MIT](LICENSE)
