# harnesslab

**You picked a cheap model like DeepSeek to save money. harnesslab tells you which harness settings make it actually work, with error bars and $/task, then exports them to Aider.**

[Website, with a replay of a real run](https://arslanym.github.io/harnesslab/)

A coding agent is two things: the **model** and the **harness** around it (the tools, edit format, feedback loops and planning aids). Cheap models are more sensitive to the harness than frontier models are. A search-replace edit format that Claude handles cleanly can make a cheap model fail half its edits, and a model that writes slightly broken tool-call JSON can lose a run that a one-line repair would have saved.

harnesslab is a small coding agent written from scratch in TypeScript, plus a lab around it. It runs the same model on hidden-test tasks under different harness configs, then reports which switches help, with confidence intervals instead of single-run percentages.

> **Status: v1.1.** Install-free with `npx @arslanym/harnesslab`. Everything works end to end and is tested: agent, sandbox, grading, bench, statistics, report, export and website. v1 ships the tool; it does not ship published benchmark results yet. Run the bench on your own key to get yours.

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

First full bench (`v1-full`, 2026-12-26): DeepSeek Flash, 48 tasks × 6 configs × 3 trials = 864 sandboxed runs. It took 68 minutes, cost $10.43, and had 0 errors and 0 contaminated runs.

| config | pass@1 [95% CI] | Δ vs full [95% CI] | pass^3 | $/task | steps |
|---|---|---|---|---|---|
| full | 93% [88–97] | — | 85% | $0.0123 | 16.8 |
| no-feedback | 84% [74–93] | **−9 [−17, −3]** | 79% | $0.0119 | 17.4 |
| no-todo | 94% [88–99] | +1 [−4, +8] | 90% | $0.0108 | 13.7 |
| no-repair | 90% [83–95] | −3 [−8, +1] | 75% | $0.0129 | 16.6 |
| whole-edit | 88% [81–94] | −5 [−10, 0] | 79% | $0.0136 | 16.6 |
| baseline | 91% [84–97] | −2 [−8, +3] | 85% | $0.0109 | 14.9 |

- **Test feedback is the switch that matters.** It is the only feature whose Δ interval excludes zero: without it, pass@1 drops 9 points.
- **The plan tool buys nothing for this model.** `no-todo` matches `full` on accuracy, takes 3 fewer steps and costs 12% less, so `export` picks it.
- **Whole-file edits and no tool repair lean worse,** but their intervals touch zero. More trials or more tasks would settle them.
- One model so far. Rows for DeepSeek Flash with thinking and V4 Pro come next.

The full report, per-task table and raw results are in [`results/v1-full/`](results/v1-full/). The website renders the same `report.json`.

## Quickstart

Needs macOS (for the sandbox), Node 22.12+ and an API key for the model you want to test (DeepSeek by default; see [Supported models](#supported-models)). Nothing to clone: run it with `npx` from any project folder.

```bash
export DEEPSEEK_API_KEY=sk-...   # or put DEEPSEEK_API_KEY=sk-... in a .env in the current folder

npx @arslanym/harnesslab --help
npx @arslanym/harnesslab run --task date-off-by-one   # one run with a live step log, about half a cent
npx @arslanym/harnesslab models                       # providers, which keys are set, known prices
npx @arslanym/harnesslab check-model openai/gpt-6-luna   # tiny live check before you spend on a bench
npx @arslanym/harnesslab bench --dry-run              # plan and cost estimate; calls no model
npx @arslanym/harnesslab bench --k 3 --max-usd 15     # the matrix; writes ./runs/<bench-id>/
npx @arslanym/harnesslab report                       # REPORT.md and report.json for the newest bench
npx @arslanym/harnesslab export --format aider --out .aider.conf.yml
npx @arslanym/harnesslab show runs/<bench-id>/traces/<run>.jsonl
npx @arslanym/harnesslab check-tasks                  # every fixture: hidden tests fail on repo/, pass on solution/
```

Or install it once and use the short command: `npm install -g @arslanym/harnesslab`, then `harnesslab run --task date-off-by-one`. The package is scoped because npm treats the bare name `harnesslab` as too close to an unrelated package.

The task fixtures ship inside the package. Everything harnesslab writes (`runs/`: results, traces, reports) goes into the folder you run it from, and that folder is where it looks for `.env`. A key in `./.env` wins over an exported one. If a model's key is not set, `run` and `bench` stop before calling anything. The pre-1.2 name `HARNESSLAB_API_KEY` still works, for DeepSeek only.

### From source

For contributors. The same commands run from the TypeScript source through `npm run harnesslab --`:

```bash
git clone https://github.com/ArslanYM/harnesslab.git && cd harnesslab
npm install
cp .env.example .env              # then put your key in DEEPSEEK_API_KEY

npm run harnesslab -- check-tasks
npm run harnesslab -- run --task date-off-by-one
npm run harnesslab -- report      # in a checkout, this also writes the website data (site/public/report.json)
```

`bench --dry-run` prints the plan before anything is spent:

```
  ╭─────────────────────────────────────────────────────────────────────────────╮
  │  bench    bench-20261226-095358                                             │
  │  matrix   48 tasks × 1 models × 6 configs × k=3 = 864 runs                  │
  │  to run   864                                                               │
  │  models   deepseek-flash                                                    │
  │  configs  full · no-feedback · no-todo · no-repair · whole-edit · baseline  │
  │  estimate ~$8.63 (peak prices) · budget $15.00 ✓                            │
  │  sandbox  ● sandbox-exec · no network · no home dir · no other runs         │
  ╰─────────────────────────────────────────────────────────────────────────────╯
```

The estimate assumes an average run. The harder tasks take more steps, and a calibration run on them cost about 1.7× the estimate, which is why the example cap is $15. If the cap is reached, the bench stops cleanly and resumes later from where it stopped.

Each bench writes `results.jsonl` one line at a time, so an interrupted bench resumes where it stopped. Resuming with different settings, or with a model whose settings changed, is refused, so a table never mixes two setups; the prices stay the ones the bench started with. The budget covers the whole bench, including what earlier sessions spent. The bench refuses to start if spent plus estimate is over `--max-usd`. While running, it starts with one run to learn the real per-run cost, then stops dispatching before spent plus in-flight runs would pass the budget. It also stops after 5 API/infrastructure errors in a row.

## How grading works

- **48 tasks** in 4 categories (bug fixes, small features, refactors, spec implementations), 12 each. Half are small single-file tasks; half are harder multi-file ones, each in `tasks/<id>/`: a `repo/` the agent works in, a `hidden/` test file it never sees, and a `solution/` used only to validate the task itself.
- Each run gets a **fresh copy** of `repo/` in a temp directory. The agent sees the task prompt and the visible tests.
- After the run, the grader copies the result into a separate directory, adds the hidden tests, and runs them. **Pass means the hidden tests pass.**
- **Isolation:** the OS sandbox (see [Safety](#safety-and-limitations)) means the agent can't read `tasks/`, other runs, or the grading directory at all. File tools also refuse paths that escape the run directory, including escapes through symlinks.
- **Contamination check:** if any tool call even *tries* to reach `hidden/`, `solution/` or the tasks directory (quote tricks and JSON escapes included), the run is marked contaminated and graded as a failure.
- **Exact test counts:** a run passes only if the hidden tests exit 0 with zero failures *and* the number of passing tests matches what the reference solution scores.
- `check-tasks` proves every fixture is fair: the hidden tests must **fail** on the untouched repo and **pass** on the reference solution. `check-tasks --write-counts` records each task's hidden test count.
- **Error runs don't count:** a run that dies on an API outage or crash is kept in `results.jsonl` but left out of pass rates, and a resumed bench retries it.

## Statistics

With 48 tasks, single-run percentages mislead, so the report uses:

- **pass@1 with a cluster bootstrap over tasks** (2,000 resamples, seeded). Trials of the same task are correlated, so tasks are the unit that gets resampled. A naive Wilson interval is shown alongside for comparison; it is too narrow, and that's the point.
- **pass^k**: the share of tasks solved in *all* k trials, as a measure of reliability.
- **Paired Δ vs `full`**: the per-task difference, bootstrapped. In the terminal it is coloured only when its CI excludes 0.
- **$/task** from actual token usage, including cache reads, cache writes and long-prompt tiers where the provider charges for them.

## Supported models

`--model` and `--models` take `provider/model-id`. Everything after the first `/` is the provider's own id, so `openrouter/z-ai/glm-5.3-flash` works. The short names `deepseek-flash` (thinking off), `deepseek-flash-think` and `deepseek-v4-pro` still work too.

| provider | key variable | priced out of the box |
|---|---|---|
| `deepseek` | `DEEPSEEK_API_KEY` | `deepseek-flash`, `deepseek-v4-pro` |
| `openai` | `OPENAI_API_KEY` | `gpt-6-luna` (runs with reasoning off, which its Chat Completions API needs for tool calls) |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` (native Messages API, with prompt caching) |
| `qwen` | `DASHSCOPE_API_KEY` | `qwen3.8-flash` (international endpoint) |
| `zai` | `ZAI_API_KEY` | `glm-5.3-flash` |
| `google` | `GEMINI_API_KEY` | `gemini-2.5-flash-lite`, `gemini-3.8-flash` |
| `openrouter` | `OPENROUTER_API_KEY` | every paid model, from OpenRouter's public catalog |
| `mistral` | `MISTRAL_API_KEY` | `mistral-small-2603` |
| `groq` | `GROQ_API_KEY` | none |
| `together` | `TOGETHER_API_KEY` | none |
| `ollama` | none (local) | everything, at $0 |

Only DeepSeek has been benched so far. The others are built from their providers' documentation and tested against mock servers, so run `check-model <provider/model-id>` first: it makes two tiny calls and says whether the key, tool calling, the second turn and the token counts work, and what to change if they don't.

**Any other model** goes in `harnesslab.models.json`, in the folder you run from:

```json
[
  {
    "label": "my-model",
    "provider": "groq",
    "id": "some/model-id",
    "price": { "inputHit": 0.05, "inputMiss": 0.10, "output": 0.40 }
  },
  {
    "label": "my-gateway",
    "id": "team-model",
    "baseURL": "https://llm.example.com/v1",
    "apiKeyEnv": "MY_GATEWAY_API_KEY",
    "price": { "inputHit": 0.05, "inputMiss": 0.10, "output": 0.40, "cacheWrite": 0.125 },
    "extraBody": { "reasoning_effort": "low" },
    "quirks": { "temperature": "omit", "maxTokensParam": "max_completion_tokens" }
  }
]
```

- **`price`** is in USD per 1M tokens. A model without a known price is refused rather than counted as $0. For prompts billed at another rate past some length, add `"tiers": [{ "above": 100000, "inputHit": …, "inputMiss": …, "output": … }]`.
- **`apiKeyEnv`** is the *name* of the variable (ending in `_API_KEY`), never the key: a file with a key in it is rejected. A vendor's own variable, such as `OPENAI_API_KEY`, is only sent to that vendor, so give a gateway its own.
- **`baseURL`** must be https, except on `localhost` and `127.0.0.1`.
- **`quirks`**: `temperature` (`send` or `omit`), `maxTokens`, `maxTokensParam` (`max_tokens` or `max_completion_tokens`), `reasoning` (`echo` or `strip` the model's reasoning on the next turn), `thinking` (`true` or `false`, for cost estimates).
- **`headers`** adds HTTP headers, but no credentials.

Two things to know about **OpenRouter**. One model id can be served by many hosts at different prices and quantizations, so pin one for a fair comparison: `"extraBody": { "provider": { "order": ["<host>"], "allow_fallbacks": false } }`. And its catalog lists the cheapest host, so estimates can be low; the recorded cost is what OpenRouter says it charged.

## Safety and limitations

- **The agent runs shell commands on your machine, so on macOS every command is sandboxed by the OS.** Each command the agent (or its code, or the tests) runs is wrapped in `sandbox-exec` with a profile that:
  - blocks the network
  - blocks your home directory, the harnesslab package or checkout wherever it lives (`tasks/`, with the hidden tests and solutions), and the folder you ran harnesslab from (`.env`, `runs/`)
  - blocks every other harnesslab run or grading directory
  - blocks **all writes outside the command's own directory**, and reading what others left in `/tmp` or the system tmpdir, so one trial (or agent code running during grading) has nowhere to stash hidden tests for another; each command gets a private `TMPDIR` inside its run directory
  - blocks inspecting other processes, the clipboard, and driving other apps (`osascript`, `open`, Apple Events)

  The command's own run directory stays open.
- **No process outlives its command.** The whole process group is killed when a command ends. Daemons that escaped the group with `setsid` are also killed, found by a per-command marker in their environment or a working directory inside the run. A process that both scrubs its environment and leaves the run directory could survive. It would still be sandboxed, with no writes and no network. Full containment needs a container.
- File tools refuse anything that isn't a regular file (a FIFO would otherwise block the harness), plus symlink escapes. There are also output caps and a denylist as a first line of defence.
- **Linux and Windows have no sandbox yet.** Both `run` and `bench` refuse to start without one unless you set `HARNESSLAB_NO_SANDBOX=1`. If you do, the agent's commands run as you: they can read your home folder, `.env` and the hidden tests, and reach the network. Only do that inside a container or VM. Container isolation is planned.
- API keys are read from `./.env` (or the exported variables) by the CLI process only. A vendor's key is only sent to that vendor's own address. Keys are never placed in any environment, and tool subprocesses get an allowlisted environment without them, so agent commands can't see them.
- Grading requires the exact number of passing hidden tests recorded for each task, so a module that calls `process.exit(0)` doesn't pass. An agent that deliberately monkey-patches `assert` could still fool the grader. Traces make that visible, but it isn't detected automatically.
- The tasks are small JavaScript repos. They show which harness features help a model on contained tasks; they are not SWE-bench.
- 48 tasks still give wide intervals. The report says so instead of hiding it.
- API keys are redacted from traces, but don't share traces from runs you haven't reviewed.

## Related work

harnesslab doesn't claim the idea is new. The research below measures harness effects at much larger scale; harnesslab is a laptop-scale, reproducible way to ask the same question about *your* model in minutes.

- Barbaste et al., [*Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents — A Source-Code Study of Eleven Systems*](https://arxiv.org/abs/2609.00006): design patterns across Claude Code, Codex CLI, Aider, OpenHands and others.
- Lin et al., [*Agentic Harness Engineering: Observability-Driven Automatic Evolution of Coding-Agent Harnesses*](https://arxiv.org/abs/2604.25850): evolves the harness automatically and reports large Terminal-Bench gains from harness changes alone.
- Dai et al., [*Lita: Light Agent Uncovers the Agentic Coding Capabilities of LLMs*](https://arxiv.org/abs/2509.25873): a minimal agent competitive with heavier workflows.
- Gloaguen et al., [*Evaluating AGENTS.md: Are Repository-Level Context Files Helpful for Coding Agents?*](https://arxiv.org/abs/2602.11988): context files often don't help and cost more, which is a case for measuring before adding.
- [mini-swe-agent](https://github.com/SWE-agent/mini-swe-agent): a bash-only minimal agent from the SWE-agent team.
- [Aider LLM leaderboards](https://aider.chat/docs/leaderboards/): compare models and edit formats on a polyglot benchmark.

## How this was built

harnesslab was designed and built by its author, test-first, with two rounds of adversarial security review: fresh reviewers tried to break the sandbox, the grader and the budget guard, and every confirmed finding was fixed with a test. The concepts behind each piece are written up as short guides in [`docs/guides/`](docs/guides/README.md), and the decision log is in [`DECISIONS.md`](DECISIONS.md).

## Layout

```
src/
  agent/        loop, tools (read/bash/edit/write/todo/finish), bash guard, tool-call repair, prompt
  model.ts      the OpenAI-compatible transport
  providers/    presets, model file, keys, prices, retries, the Anthropic transport, check-model
  runner/       runOne (agent → grade → contamination → cost), bench (matrix, budget, resume, pool)
  report/       statistics, report builder, markdown and terminal renderers
  export/       Aider config export
  ui/           terminal theme and renderers (truecolor / 256 / plain, NO_COLOR aware)
  trace/        JSONL tracer with secret redaction
  tasks/        loading, run dirs, grading, fixture checks
  util/         sandbox, command runner, package paths
tasks/          48 fixtures: repo/ hidden/ solution/ task.json
site/           the website (Vite + TypeScript, no framework): real CLI captures + interactive bench
tests/          vitest
```

## Development

```bash
npm test            # vitest
npm run typecheck   # tsc --noEmit
npm run build       # bundle src/cli.ts into dist/cli.js (what `npx @arslanym/harnesslab` runs)
cd site && npm install && npm run dev   # the website
```

### Publishing

The npm package is the esbuild bundle (`dist/cli.js`, with `openai` as its only runtime dependency) plus `tasks/`, `README.md` and `LICENSE`. The package name is `@arslanym/harnesslab` (`publishConfig.access` is `public`); the command it installs is `harnesslab`. `npm publish` runs `prepublishOnly` first, which typechecks, runs the tests and rebuilds `dist/`, so a red build can't be published. Check the contents with `npm pack --dry-run` before publishing.

## License

[MIT](LICENSE)
