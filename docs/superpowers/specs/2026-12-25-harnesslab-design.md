# harnesslab: design

*Date: 2026-12-25 · Status: approved by author*

## 1. Intent: what this is and why

harnesslab is a **small coding agent written from scratch in TypeScript, plus a lab that measures which harness features actually help a given model.**

A coding agent has two parts: the **model** and the **harness** (the tools, edit format, feedback loops and planning aids around the model). Recent papers argue the harness moves results about as much as the model. Their evidence is research code at SWE-bench scale (Docker, hours of compute). No small, local tool answers "which harness features help *my* model?" in minutes. harnesslab is that tool.

**Why the author is building it** (this shapes every trade-off):
1. **Learning.** The author (an applied AI engineer, about 2 years in, strong in TypeScript) wants to understand coding agents from the inside. The author writes the core loop by hand, so learning beats speed whenever the two conflict.
2. **Career signal.** The 2026 market punishes missing **evals**, **observability** and **verification**. The README's ablation table, with honest statistics, is the deliverable a hiring manager sees.
3. **Foundation.** Day 3's project (taintloop, a prompt-injection defense) will reuse this loop, the task suite and the trace format. Keep them modular.

## 2. Goals, non-goals, anti-goals

**Goals (v1, about one focused day)**
- An agent loop over any OpenAI-compatible chat-completions API with tool calling. DeepSeek is the default.
- 4 core tools plus 1 optional tool, and 3 harness switches (section 5).
- 12 small fixture tasks with hidden grading tests.
- A runner that executes a config × model × task × k matrix, then writes JSONL traces and a markdown results table with confidence intervals and cost.
- A trace viewer, so anyone can replay what the agent did.
- Learning artifacts: `DECISIONS.md`, `LEARNING.md` and a teaching-mode `CLAUDE.md`.

**Non-goals (v1)**
- Not a product that competes with Claude Code. It's a lab.
- No Docker, no SWE-bench, no repo map, no context compaction, no web UI. Repo map and compaction are v1.1 switches.
- No Python fixture tasks in v1. The machine has no `uv` or `pytest` set up. Python tasks are v1.1.

**Anti-goals (failure even if it "works")**
- The agent can read or modify the hidden tests. That invalidates every number.
- Numbers without uncertainty. With 12 tasks, single-run percentages mislead.
- The API key leaks into traces, logs, the README or the agent's subprocess environment.
- The README claims the idea is new. It must cite the papers and frame itself as a laptop-scale, reproducible tool.
- Claude writes the parts the author should write (section 9).

## 3. Constraints

- **Machine:** Apple M1 with 16 GB RAM, Node 22.14, git, Bun and gh available. No local LLM runtime yet.
- **Model access:** a DeepSeek API key only, at an OpenAI-compatible endpoint (`https://api.deepseek.com`). The models are `deepseek-chat` and `deepseek-reasoner`. **Before relying on it, a 5-minute spike must confirm that `deepseek-reasoner` supports tool calling through the API.** If it doesn't, the second table row becomes `deepseek-chat` at a different temperature or setting, or a free-tier model from another OpenAI-compatible provider. Later, Ollama can add a local row.
- **Budget:** a full default run should cost about **$5 or less**. Sizing: about 360 runs × about 10 steps × about 8k tokens is roughly 29M tokens, mostly cache-hit input. The runner must print a cost estimate first (`--dry-run`) and enforce `--max-usd`.
- **Secrets:** the key comes from `HARNESSLAB_API_KEY` (and a `.env` file that is gitignored). It is **never** passed to tool subprocesses: the subprocess environment is built from an allowlist.
- **Safety without Docker:** the agent runs shell commands on the host. Mitigations: each run happens in a fresh temp directory, there is a per-command timeout (30s) and an output cap, the subprocess env is minimal, and a small denylist blocks obviously destructive or networked commands (`rm -rf /`, `sudo`, `curl`, `wget`, `ssh`, `git push`, and writes to absolute paths outside the run directory). The README states the risk plainly. `sandbox-exec` or Docker is v1.1.

## 4. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | **Fully from scratch:** plain `openai` npm client for HTTP only, hand-written loop, tools and context | Slower, but every agent concept is visible and owned by the author | **Chosen by the author** |
| B | Agent framework (Vercel AI SDK, Mastra) runs the loop and tool calling | Faster, but hides the parts worth learning and interviewing on | Rejected |
| C | Python implementation | Fills the Python gap, but Day 2 (toolclash) is Python already; TypeScript fits the author's strengths and portfolio | Rejected |

## 5. How it works

### 5.1 Agent loop (`src/agent/loop.ts`, **written by the author**)
```
messages = [system(prompt built from config), user(task.prompt)]
for step in 1..maxSteps:
    response = model.chat(messages, tools = toolsFor(config))
    record usage (prompt, cached, completion tokens) → cost
    append the assistant message
    if no tool calls → stop (reason: "no_tool_call")
    for each tool call:
        result = runTool(call, ctx)      // errors become tool results, never crashes
        append a tool message (truncated to N chars)
        if call is finish → stop (reason: "finish")
    if config.testFeedback and an edit happened this step:
        append a user message with the visible-test output
stop (reason: "max_steps") if the loop runs out
```
Each step emits a trace event. Bad tool arguments (invalid JSON, unknown tool) go back to the model as error results. That is part of what the harness gets measured on.

### 5.2 Tools (`src/agent/tools/`)
| Tool | Notes |
|---|---|
| `read_file(path, start?, end?)` | Paths resolved inside the run dir. Refuses `..` escapes and the hidden-test path. |
| `bash(command)` | cwd = run dir, 30s timeout, combined output capped (head plus tail), denylist, allowlisted env. |
| `write_file(path, content)` | Available only when `--edit=whole`. |
| `edit_file(path, old_str, new_str)` | Available only when `--edit=search-replace`. `old_str` must match **exactly once**; zero or multiple matches return an explanatory error. **The author writes the matching logic.** |
| `finish(summary)` | Ends the run. |
| `todo_write(items[])` | Available only when `--todo=on`. Stores the plan and returns it; the system prompt tells the agent to keep it current. |

### 5.3 Harness switches
- `--edit=whole|search-replace`: which edit tool is offered.
- `--test-feedback=on|off`: when on, after any step that edited a file, **the harness itself** runs the task's visible test command and appends the result. When off, nothing is injected (the agent may still choose to run tests via `bash`). This isolates the harness feature, not the model's initiative.
- `--todo=on|off`: as above.
- Also: `--max-steps` (default 25) and `--temperature` (default per model).

### 5.4 Tasks (`tasks/<id>/`)
Each task holds:
- `repo/`: a tiny **JavaScript ESM** project with **zero dependencies**, using Node's built-in test runner (`node --test`), so no `npm install` per run.
- `task.json`: `{ id, category, prompt, visibleTestCmd, hiddenTestCmd }`.
- `hidden/`: grading tests, **stored outside `repo/`** and never copied into the run dir until grading.

**Grading:** after the agent stops, copy the final run dir to a fresh grading dir, copy `hidden/` in, and run `hiddenTestCmd`. Exit 0 = pass. The agent's own claims don't count.

**The 12 tasks:** 4 bug fixes, 4 small features, 2 multi-file refactors, 2 spec-reading tasks (the prompt holds a precise spec and visible tests cover only part of it). Each repo has a few files, plus a distractor file or two, so reading the right thing matters. Calibration target: the baseline config should pass about 30–60% on `deepseek-chat`. If every config passes everything, the table shows nothing.

### 5.5 Runner (`src/runner/`)
- `harnesslab run --task <id> [switches]`: one run, live output.
- `harnesslab bench --models a,b --configs default --k 3 [--concurrency 4] [--max-usd 5] [--dry-run]`.
- **Default config set** (one-at-a-time ablation from "full", plus a bare baseline):
  1. `full`: search-replace, feedback on, todo on
  2. `full − feedback`
  3. `full − todo`
  4. `full with whole-file edits`
  5. `baseline`: whole-file edits, feedback off, todo off
- Results are appended to `runs/<benchId>/results.jsonl`, one line per run. A rerun with the same `benchId` **resumes**, skipping completed cells.
- Exponential backoff on 429 and 5xx responses.

### 5.6 Metrics and report (`src/report/`)
Per (model, config):
- **pass@1**: the mean success over all task × trial runs, with a **95% Wilson interval**.
- **pass^k**: the share of tasks where **all k trials** passed. This measures reliability.
- **$/task**, **mean steps**, **mean tokens**, **p50 wall time**, and the stop-reason breakdown.
- Output: `REPORT.md` with the main table plus a per-task pass grid (tasks × configs). The author writes the Wilson function.
- **Cost:** from usage × a price table in `harnesslab.config.ts` (input cache-hit, input cache-miss, output, per model). The table must be checked against the provider's current pricing page before the README is published.

### 5.7 Traces and viewer
- `runs/<benchId>/traces/<runId>.jsonl`: events `run_start`, `model_call` (messages delta, usage, latency), `tool_call`, `tool_result`, `feedback`, `run_end` (reason, pass/fail, cost).
- Secrets are redacted on write: anything matching the key or common key patterns.
- `harnesslab show <runId>` pretty-prints a trace as a readable transcript.
- An OpenTelemetry GenAI exporter is v1.1 (the trace schema should map onto it easily).

### 5.8 Project layout
```
harnesslab/
  src/agent/{loop.ts, tools/, prompt.ts, model.ts}
  src/runner/  src/report/  src/cli.ts
  tasks/<12 task dirs>
  runs/            (gitignored)
  docs/superpowers/specs/  DECISIONS.md  LEARNING.md  CLAUDE.md  README.md
```
Stack: TypeScript (strict), `tsx` for running, `vitest` for harnesslab's own unit tests, `openai` npm client, a small CLI argument parser. Nothing else unless justified in `DECISIONS.md`.

## 6. Testing harnesslab itself
- Unit tests: edit matching (0/1/many matches, whitespace), path-escape refusal, denylist, Wilson and pass^k math, the cost function, redaction.
- A **fake model** (scripted responses) drives the loop end to end in tests, with no API spend.
- Every fixture is checked two ways: the hidden tests **fail** on the untouched repo, and **pass** on a reference solution kept in `tasks/<id>/solution/` (never copied into run dirs).

## 7. Order of work (Day 1)
1. **Spike (5 min):** one DeepSeek tool call with each model. Confirm the request and response format and the usage fields.
2. Scaffold, config and model client (Claude).
3. **Core loop (author)**, driven by the fake model and its tests.
4. Tools; **edit matching (author)**.
5. 3–4 fixture tasks first, then one real run end to end, then the remaining tasks.
6. Runner, report and **Wilson function (author)**.
7. Dry run, then the full bench, then the README with the real table, plus the limitations and the citations section.

## 8. Decided by the author
- Build harnesslab first; Day 2 is toolclash and Day 3 is taintloop on this loop.
- Approach A: from scratch in TypeScript on Node.
- Model provider: DeepSeek.
- The author must learn while building: the author writes the core pieces and Claude teaches.

## 9. Teaching protocol (Claude's working rules, also put in `CLAUDE.md`)
- Before each component: explain the concept and the 2–3 ways to do it, pick one, and record it in `DECISIONS.md`.
- **Author-written parts:** the core loop, the edit matching and the Wilson interval. Claude writes failing tests and a TODO stub, the author implements, Claude reviews like a senior engineer (hints first, no full solutions unless asked).
- Before running anything interesting, ask the author to **predict** the outcome.
- After each milestone, add 3–5 interview-style quiz questions to `LEARNING.md`.
- Show diffs in small pieces and explain the non-obvious lines.
- **Comeback mode** (the author hasn't coded in about a year): never hand over a blank file. Each author-written part arrives as a skeleton with numbered `// STEP n:` comments, the exact types and API names needed, and failing tests. The author fills in a few lines per step and runs the tests after each one. Hints escalate in three levels: a concept nudge, then the shape of the code, then the line itself (only when asked). Each part opens with a 2-minute refresher on the TypeScript feature it uses (async/await, discriminated unions, and so on).

## 9b. Project website (added at approval)

A landing site for harnesslab in `site/`, **inspired by a black hole**: dark, cinematic and modern. The centrepiece is a real-time WebGL black hole (accretion disk, gravitational lensing, a photon ring) rendered with a shader, with a static fallback for reduced motion and weak devices. Content:
- a hero section with the one-liner
- "how it works": the loop and the switches, visualised as matter spiralling inward
- **the real results table**, loaded from the bench's `REPORT` JSON
- a quickstart
- links to GitHub

Stack (Claude's call): Vite + TypeScript + three.js, static output, deployable to GitHub Pages or Vercel. It ships with placeholder numbers clearly marked as such, then switches to the real results once the bench has run. Claude builds it in parallel with the agent; it is not an author-written learning part.

## 10. Calls made after the builder review (Claude's calls; the author can override)

1. **Hidden-test isolation is best-effort, but every breach is detected.** Without Docker, `bash` on the host can still `cat` absolute paths. In v1:
   - (a) `bash` rejects commands containing absolute paths outside the run dir and any reference to `hidden/`, `solution/` or the harnesslab `tasks/` path.
   - (b) A post-run detector scans every tool call in the trace for those markers. Flagged runs count as **failures** and are reported in a `contaminated` column.
   - (c) The README says isolation is not a sandbox. `sandbox-exec` stays in v1.1.
2. **Statistics respect that the trials are correlated.**
   - The 3 trials of a task are not independent. So the headline interval for pass@1 is a **cluster bootstrap over tasks** (resample tasks, keeping their k trials together).
   - The author still writes the Wilson function, and the report shows it alongside for comparison and teaching. This contrast goes into `LEARNING.md`.
   - Each config also gets a **paired difference against `full`**: per-task success-rate deltas with a bootstrap CI.
   - "No detectable difference at n=12 tasks" is an acceptable, honest headline.
   - The task format makes adding tasks cheap, and v1.1 targets 24 tasks.
3. **Edits through `bash` are allowed and measured.**
   - After every step the harness hashes the run dir's files. Any change counts as "an edit happened", whichever tool made it, and that change triggers test feedback.
   - Traces record `edit_via: tool|bash`, and the report shows a `bash-edit rate` column. This tells us whether the `--edit` switch actually changed behaviour.
4. **Scope and budget priorities.**
   - Must-haves, in order: loop, tools, 12 tasks, runner, report, README.
   - Cut first if time runs out: the trace viewer (the raw JSONL is readable), then `todo_write`, then the `deepseek-reasoner` row.
   - The bench runs **task-major**: every config × model × trial of a task finishes before the next task starts. A budget stop then leaves complete rows for fewer tasks, never a lopsided matrix.
   - `--dry-run` estimates the cost, with output tokens weighted more heavily for the reasoner. A real run **refuses to start** if the estimate exceeds `--max-usd`; it never silently shrinks the matrix.
   - The fallback for the second row needs no second key: use `deepseek-chat` with a different setting, or skip the row.
5. **Hooks for Day 3 (taintloop) are built into the loop now.**
   - The loop accepts optional hooks: `beforeToolCall(call, ctx) → allow | deny(reason) | ask`, `afterToolResult(result, ctx) → result`, and `beforeModelCall(messages, ctx) → messages`.
   - Every internal message part carries `source: user | system | tool:<name> | harness` metadata, which goes into the trace.
   - Day 1 uses no hooks. They are plain no-op defaults, so the author's loop stays simple.

## 11. Left to the builder
Exact task contents (within the category mix and calibration target), system prompt wording, the CLI library, output truncation limits, the concurrency default, the report's visual formatting, and file names inside `src/`.

## 12. Revision 2 (2026-12-26): positioning as a profiler for cheap models (approved by the author)

A competitor check found that "tunes itself to your repo" (RELAI agent-eval-loop, codeprobe), "a daily-driver agent for cheap models" (OpenCode, Kilo, Cline), "safe on untrusted code" (GitHub Agentic Workflows, Invariant, FIDES) and "PR proof receipts" (Codex, Copilot) are all occupied. **Where this revision conflicts with an earlier section, it overrides it.**

**Positioning:** *"You picked DeepSeek, Qwen or GLM to save money. harnesslab tells you which harness settings make it actually work, with error bars and $/task, then runs with them or exports them to Aider or OpenCode."*
- **Target user:** people already running cheap or open models through OpenAI-compatible endpoints who suspect their harness holds the model back.
- **Not:** a Claude Code or Cursor replacement. Interactive chat mode is postponed to after v1.

**Changes:**
1. **New switch `--tool-repair=on|off`.** When on, malformed tool-call arguments go through a lenient repair step: strip code fences, remove trailing commas, convert single quotes to double quotes, and parse a JSON object embedded in surrounding text. If repair still fails, the error result includes the tool's JSON schema and a valid example, so the model gets one guided retry. When off, the model gets a plain "invalid JSON arguments" error. Traces record `repaired: true|false`.
2. **The default config set has 6 configs:**
   - `full`: search-replace, feedback, todo and repair all on
   - `no-feedback`, `no-todo`, `no-repair`
   - `whole-edit`
   - `baseline`: whole, with feedback, todo and repair all off
3. **Tasks: 24** (6 per category). v1.1 targets 40.
4. **Pilot gate after 8 tasks:** run `baseline` vs `full` with k = 5 on `deepseek-chat`. If no switch's paired delta has a CI that excludes 0, stop and revisit the tasks or the story before writing the remaining 16 tasks. Record the result in DECISIONS.md.
5. **Budget:** the full bench is larger now. The dry run decides, and `--max-usd` default is 10. If the estimate is higher, run k = 3 on one model first.
6. **Stretch goal: `harnesslab export --format aider --from <benchId>`** writes the best config as Aider model settings (`edit_format` and related fields) and documents which switches have no Aider equivalent.
7. **Comparison rows:** the two DeepSeek models from the author's key. A second cheap model or a Sonnet reference row via OpenRouter is optional, later, and only if the author adds a key.
8. **The README and the website lead with the positioning sentence** and the "same cheap model, +N points from flags" headline, but only if the data supports it.
