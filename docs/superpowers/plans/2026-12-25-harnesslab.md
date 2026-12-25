# harnesslab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A from-scratch TypeScript coding agent that profiles cheap models (spec §12), with 4 harness switches, 24 hidden-test fixture tasks, and a bench and report that measure which switches help DeepSeek models. Plus a black-hole-themed project website.

**Architecture:** The agent has a hand-written loop (`runAgent`) over an OpenAI-compatible `ModelClient`. Tools are plain objects behind a `Tool` interface, chosen per `HarnessConfig`. Every run happens in a temp copy of a fixture repo, is graded by hidden tests copied in only afterwards, and is traced to JSONL. The bench plans a task-major matrix, resumes from `results.jsonl`, and the report computes cluster-bootstrap statistics. The report's JSON is also the data source for the website.

**Tech Stack:** Node 22.14 · TypeScript (strict) · `tsx` · `vitest` · `openai` npm client · `node:util` `parseArgs` for the CLI · fixtures in zero-dependency JS ESM with `node --test` · site: Vite + TypeScript + three.js

**Spec:** `docs/superpowers/specs/2026-12-25-harnesslab-design.md` (§12, Revision 2, overrides earlier sections)

## Global Constraints

- Default provider DeepSeek, base URL `https://api.deepseek.com`, models `deepseek-chat` and `deepseek-reasoner`.
- Key comes from `HARNESSLAB_API_KEY` (and a gitignored `.env`). It is never in a tool subprocess environment, trace, log or README.
- Tool subprocess env is an allowlist only: `PATH`, `LANG`, `TMPDIR`, with `HOME` set to the run dir.
- `bash`: cwd = run dir, 30 s timeout, combined output capped (head + tail), with a denylist (`rm -rf /`, `sudo`, `curl`, `wget`, `ssh`, `git push`, absolute paths outside the run dir, and any reference to `hidden/`, `solution/` or the harnesslab `tasks/` path).
- `--max-steps` default 25. Bench default k = 3. Budget is enforced: a run **refuses to start** if the estimate exceeds `--max-usd` (default 10).
- Fixtures are JavaScript ESM with zero dependencies. Visible tests run with `node --test "test/**/*.test.js"`; hidden tests live in `tasks/<id>/hidden/` and run as `node --test "__hidden__/**/*.test.js"` in the grading dir.
- A run counts as passed only if the hidden tests exit 0. A contaminated run counts as failed.
- The bench order is **task-major**.
- Learning rules (apply to every task): **AUTHOR** tasks arrive as a skeleton with `// STEP n:` comments plus failing tests. Hints escalate concept → shape → line. Claude never writes those bodies unless the author asks. Ask for a prediction before any interesting run. Record every non-obvious choice in `DECISIONS.md`. Add 3–5 quiz questions to `LEARNING.md` per milestone.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **The model sends malformed tool-call JSON, an unknown tool name, or an empty response.** The run must not crash: the error goes back to the model as a tool result and is traced. (Task 6)
2. **A tool produces huge or never-ending output** (`cat` of a big file, `while true`). Expect truncation to the cap and a kill at 30 s with a clear message. (Task 4)
3. **The agent deletes or rewrites the visible tests, `package.json`, or the whole repo.** Grading still uses fresh hidden tests copied over anything with the same name, and a missing repo simply fails. (Task 8)
4. **The API returns 429, 5xx or a network error partway through a bench, and the bench is re-run.** Expect backoff, then resume with no duplicated or missing cells. (Tasks 2 and 11)
5. **Edit text with CRLF line endings, a trailing newline, or non-ASCII characters.** Exact-once matching behaves predictably and errors explain why. (Task 5)

---

## File Structure

```
harnesslab/
  package.json  tsconfig.json  vitest.config.ts  .env.example
  harnesslab.config.ts          models, prices, default config set
  CLAUDE.md  DECISIONS.md  LEARNING.md  README.md
  scripts/spike.ts               Task 1 throwaway check
  src/types.ts                   all shared types (below)
  src/model.ts                   OpenAI-compatible ModelClient + usage normalisation + retry
  src/trace/tracer.ts            JSONL tracer + redaction
  src/agent/tools/paths.ts       resolveInside
  src/agent/tools/bash-guard.ts  checkCommand, safeEnv
  src/agent/tools/edit-match.ts  applyEdit (AUTHOR)
  src/agent/tools/index.ts       tool objects + toolsFor(config)
  src/agent/execute.ts           executeToolCall (parse, hooks, errors)
  src/agent/snapshot.ts          snapshotDir, changedFiles
  src/agent/prompt.ts            buildSystemPrompt
  src/agent/loop.ts              runAgent (AUTHOR)
  src/tasks/tasks.ts             loadTasks, prepareRunDir, grade
  src/runner/contamination.ts    isContaminated
  src/runner/bench.ts            planMatrix, estimateCost, runBench, pool
  src/report/stats.ts            wilson (AUTHOR), clusterBootstrap, passHatK, pairedDelta, rng
  src/report/report.ts           buildReport, renderMarkdown
  src/show.ts                    trace pretty-printer
  src/cli.ts                     run | bench | report | show | check-tasks
  tests/**                       vitest; tests/helpers/fake-model.ts
  tasks/<id>/{task.json, repo/, hidden/, solution/}
  site/                          Vite + three.js website
```

### Shared types (`src/types.ts`, created in Task 2; every later task uses these names)

```ts
import type OpenAI from 'openai';
export type Msg = OpenAI.Chat.ChatCompletionMessageParam;
export type ToolDef = OpenAI.Chat.ChatCompletionTool;
export type Source = 'system' | 'user' | 'harness' | `tool:${string}`;
export interface AgentMessage { source: Source; message: Msg }          // source never sent to the API

export interface HarnessConfig { name: string; edit: 'whole' | 'search-replace'; testFeedback: boolean; todo: boolean; toolRepair: boolean; maxSteps: number }
export interface Price { inputHit: number; inputMiss: number; output: number }   // USD per 1M tokens
export interface ModelSpec { id: string; label: string; baseURL: string; temperature?: number; price: Price }
export interface Usage { promptTokens: number; cachedPromptTokens: number; completionTokens: number }
export interface ToolCall { id: string; name: string; argsJson: string }
export interface ModelResponse { content: string | null; toolCalls: ToolCall[]; reasoningContent?: string; usage: Usage; latencyMs: number }
export interface ModelClient { chat(req: { messages: Msg[]; tools: ToolDef[]; temperature?: number }): Promise<ModelResponse> }

export interface TaskSpec { id: string; category: 'bug' | 'feature' | 'refactor' | 'spec'; prompt: string; visibleTestCmd: string; hiddenTestCmd: string; dir: string }
export interface ToolContext { runDir: string; tasksRoot: string; todo: string[] }
export interface ToolResult { content: string; isError: boolean; finished?: { summary: string } }
export interface Tool { name: string; definition: ToolDef; run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> }

export type Decision = { kind: 'allow' } | { kind: 'deny'; reason: string };
export interface Hooks {
  beforeModelCall?(messages: AgentMessage[]): AgentMessage[];
  beforeToolCall?(call: ToolCall, ctx: ToolContext): Decision;
  afterToolResult?(call: ToolCall, result: ToolResult, ctx: ToolContext): ToolResult;
}
export type StopReason = 'finish' | 'no_tool_call' | 'max_steps' | 'error';
export interface RunOutcome { stopReason: StopReason; steps: number; usage: Usage; editsViaTool: number; editsViaBash: number }

export interface RunRecord {
  benchId: string; runId: string; taskId: string; model: string; config: string; trial: number;
  passed: boolean; contaminated: boolean; stopReason: StopReason; steps: number;
  usage: Usage; costUsd: number; wallMs: number; editsViaTool: number; editsViaBash: number;
}
export interface Interval { mean: number; lo: number; hi: number }
export interface ReportRow { model: string; config: string; n: number; tasks: number;
  pass1: Interval; pass1Wilson: Interval; passHatK: number; deltaVsFull: Interval | null;
  usdPerTask: number; meanSteps: number; meanTokens: number; p50WallMs: number;
  bashEditRate: number; contaminated: number; stopReasons: Record<StopReason, number> }
export interface ReportData { generatedAt: string; k: number; rows: ReportRow[]; perTask: Record<string, Record<string, number>> } // perTask[taskId]["model/config"] = pass rate
```

---

### Task 1: DeepSeek spike (throwaway)

**Files:** Create `scripts/spike.ts`, `.env` (gitignored), `.env.example`, `DECISIONS.md`

**Interfaces:** Produces the facts that Task 2's `model.ts` relies on: usage field names, `reasoning_content` handling, and prices.

- [ ] **Step 1:** Get the key from the author with `request_secret` (file delivery). Write `HARNESSLAB_API_KEY=` into `.env` without echoing it. `.env.example` holds the variable names only.
- [ ] **Step 2:** `npm init -y && npm i openai && npm i -D tsx typescript @types/node`. `scripts/spike.ts` sends one request per model, offering a single `get_weather(city)` tool and asking "weather in Srinagar?". It then sends the tool result back and prints the raw JSON of both responses, with the key never printed.
- [ ] **Step 3:** Run `npx tsx --env-file=.env scripts/spike.ts`. Expected: each model returns `tool_calls[0].function.name === "get_weather"`, then a final text answer.
- [ ] **Step 4:** Record in `DECISIONS.md`:
  - (a) the usage field names (expected `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens`, otherwise `prompt_tokens_details.cached_tokens`);
  - (b) whether `deepseek-reasoner` supports tools, and whether `reasoning_content` must be sent back on assistant messages in later sub-turns;
  - (c) current prices from DeepSeek's pricing page, with the date.

  If the reasoner can't call tools, record that the fallback is `deepseek-chat` with `temperature: 1.0` as the second row (spec section 10.4).
- [ ] **Step 5:** Ask the author to predict, then explain the raw response together: roles, `tool_calls`, `tool_call_id`, and usage. This is LEARNING.md entry #1. Commit (excluding `.env`).

### Task 2: Scaffold, types, config, model client

**Files:**
- Create: `package.json` scripts, `tsconfig.json` (strict, `module: nodenext`), `vitest.config.ts`, `src/types.ts` (above), `harnesslab.config.ts`, `src/model.ts`, `CLAUDE.md`, `LEARNING.md`
- Test: `tests/model.test.ts`

**Interfaces:**
- Produces:
  - `createModelClient(spec: ModelSpec, apiKey: string, opts?: { maxRetries?: number; sleep?: (ms: number) => Promise<void> }): ModelClient`
  - `costOf(usage: Usage, price: Price): number`
  - `MODELS: ModelSpec[]` and `DEFAULT_CONFIGS: HarnessConfig[]`, both from `harnesslab.config.ts`
- `DEFAULT_CONFIGS` (names are exact):
  - `full`: search-replace, feedback, todo and repair all on
  - `no-feedback`, `no-todo`, `no-repair`
  - `whole-edit`
  - `baseline`: whole, with feedback, todo and repair all off

  All have `maxSteps: 25`.

- [ ] **Step 1: Failing tests** in `tests/model.test.ts`, all using an injected fake `fetch` / OpenAI client:
  - `normalises deepseek usage`: `{prompt_cache_hit_tokens:800, prompt_cache_miss_tokens:200, completion_tokens:50}` → `{promptTokens:1000, cachedPromptTokens:800, completionTokens:50}`.
  - `normalises openai usage`: `{prompt_tokens:1000, prompt_tokens_details:{cached_tokens:300}, completion_tokens:5}` → `cachedPromptTokens:300`.
  - `retries 429 then succeeds`: the first call throws status 429 and the second returns. `sleep` is called once, with a value ≥ 500.
  - `does not retry 400`.
  - `costOf`: `costOf({promptTokens:1_000_000, cachedPromptTokens:500_000, completionTokens:1_000_000}, {inputHit:0.1, inputMiss:1, output:2}) === 2.55`.
- [ ] **Step 2:** `npx vitest run tests/model.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/model.ts`. Retry on 429, 5xx and network errors with exponential backoff (500 ms × 2^n, `maxRetries` default 5). Use Task 1's finding for `reasoningContent`. Prices in `harnesslab.config.ts` come from Task 1.
- [ ] **Step 4:** Run the tests. Expected: PASS. `npx tsc --noEmit` is clean.
- [ ] **Step 5:** Write `CLAUDE.md`:
  - the project one-liner
  - the learning rules from Global Constraints
  - the list of AUTHOR files: `edit-match.ts`, `loop.ts`, and `wilson` in `stats.ts`
  - "never put the key in output"
  - the test command

  Start `LEARNING.md` with the concepts so far. Commit.

### Task 3: Tracer and redaction

**Files:** Create `src/trace/tracer.ts` · Test `tests/tracer.test.ts`

**Interfaces:**
- Produces:
  - `redactSecrets(text: string, secrets: string[]): string`. Replaces each secret, and anything matching `/sk-[A-Za-z0-9]{16,}/`, with `[REDACTED]`.
  - `class Tracer { constructor(file: string, secrets: string[]); event(type: string, data: Record<string, unknown>): void; readonly file: string }`. Writes one JSON line per event with `{t: ISO time, type, ...data}`, using synchronous append and redacting every line.
  - `readTrace(file: string): Array<Record<string, unknown>>`
- Event types used later: `run_start`, `model_call`, `tool_call`, `tool_result`, `feedback`, `run_end`.

- [ ] **Step 1: Failing tests:**
  - `redacts literal secret and sk- pattern inside nested data`
  - `writes valid JSONL, one line per event`
  - `readTrace round-trips`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 4: Tools (paths, bash guard, read/write/finish/todo, edit wrapper)

**Files:**
- Create: `src/agent/tools/paths.ts`, `bash-guard.ts`, `index.ts`, and the stub `edit-match.ts` (throws `not implemented`)
- Test: `tests/tools.test.ts`

**Interfaces:**
- Consumes: `applyEdit` from Task 5 (stubbed until then).
- Produces:
  - `resolveInside(runDir: string, p: string): string`. Throws `Error("path escapes run dir")`.
  - `checkCommand(cmd: string, ctx: ToolContext): Decision`
  - `safeEnv(runDir: string): NodeJS.ProcessEnv`
  - `toolsFor(cfg: HarnessConfig): Tool[]`. Always returns `read_file`, `bash` and `finish`, plus `edit_file` if `search-replace`, `write_file` if `whole`, and `todo_write` if `todo`.
  - `OUTPUT_CAP = 8000` chars: keep the first 4000 and the last 4000, with a `…[N chars truncated]…` marker between.
  - `BASH_TIMEOUT_MS = 30_000`.
- Tool arguments (JSON schema in each `definition`):
  - `read_file {path, start_line?, end_line?}`: returns numbered lines.
  - `bash {command}`
  - `write_file {path, content}`
  - `edit_file {path, old_str, new_str}`
  - `todo_write {items: string[]}`
  - `finish {summary}`

- [ ] **Step 1: Failing tests** (temp dirs):
  - `resolveInside rejects ../ and absolute outside`
  - `checkCommand denies: "sudo ls", "curl x", "cat /etc/passwd", "cat ../hidden/a.test.js", "ls <tasksRoot>", "git push"`
  - `checkCommand allows: "node --test \"test/**/*.test.js\"", "cat src/a.js", "sed -i '' 's/a/b/' src/a.js"`
  - `safeEnv has no HARNESSLAB_API_KEY even when set in process.env, and HOME === runDir`
  - `bash truncates 20000-char output to cap with marker`
  - `bash kills "while true; do :; done" and reports timeout` (with the timeout lowered to 500 ms through an exported setter, for testing only)
  - `bash non-zero exit returns isError:false with exit code in content` (a failing command is information, not a tool error)
  - `toolsFor(baseline) names = [read_file,bash,write_file,finish]`
  - `toolsFor(full) includes edit_file,todo_write and not write_file`
  - `finish returns finished.summary`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement using `child_process.spawn('bash', ['-lc', cmd], {cwd, env: safeEnv, timeout})`. The `edit_file` tool reads the file, calls `applyEdit`, and writes the file only on `ok`.
- [ ] **Step 4:** Run. Expected: PASS. The edit-tool tests may stay skipped until Task 5.
- [ ] **Step 5:** Commit.

### Task 5: `applyEdit`, exact-once matching (AUTHOR)

**Files:** Modify `src/agent/tools/edit-match.ts` · Test `tests/edit-match.test.ts`

**Interfaces:**
- Produces: `applyEdit(content: string, oldStr: string, newStr: string): { ok: true; content: string } | { ok: false; error: string }`

- [ ] **Step 1 (Claude):** Write the failing tests:
  - `replaces single match`
  - `zero matches → ok:false, error contains "not found"`
  - `two matches → ok:false, error contains "2 matches" and "add more surrounding context"`
  - `empty oldStr → ok:false`
  - `newStr may be empty (deletion)`
  - `CRLF content: oldStr with \n does not match \r\n text and error mentions line endings`
  - `non-ASCII "naïve café" replaced correctly`
  - `replacement containing "$&" is inserted literally` (this catches the `String.replace` pattern trap)
- [ ] **Step 2 (Claude):** Write the skeleton, containing only `// STEP 1: reject empty oldStr`, `// STEP 2: count occurrences (hint: indexOf in a loop)`, `// STEP 3: handle 0 / >1`, `// STEP 4: splice by index, not String.replace`. Give the author the 2-minute refresher on discriminated unions.
- [ ] **Step 3 (author):** Implement. Run `npx vitest run tests/edit-match.test.ts` after each STEP.
- [ ] **Step 4:** All pass, and Task 4's skipped edit-tool tests now pass too. Claude reviews: hints only, plus one "what would break in production" question.
- [ ] **Step 5:** Add a DECISIONS.md entry (why exact-once instead of fuzzy matching) and the quiz questions. Commit, authored by the author.

### Task 6: `executeToolCall`, snapshots, system prompt

**Files:** Create `src/agent/execute.ts`, `src/agent/snapshot.ts`, `src/agent/prompt.ts` · Test `tests/execute.test.ts`, `tests/snapshot.test.ts`

**Interfaces:**
- Produces:
  - `repairToolArgs(raw: string): { ok: true; value: Record<string, unknown> } | { ok: false }`
  - `executeToolCall(call: ToolCall, tools: Tool[], ctx: ToolContext, hooks: Hooks, tracer: Tracer, opts: { toolRepair: boolean }): Promise<ToolResult>`. Handles invalid JSON, an unknown tool, a thrown exception, and a `beforeToolCall` deny. Each of these becomes `{isError:true, content:<explanation>}`. It applies `afterToolResult`, truncates to `OUTPUT_CAP`, and traces `tool_call` and `tool_result`.
  - `snapshotDir(dir: string): Promise<Map<string, string>>`: relative path → sha1, skipping `node_modules` and `.git`.
  - `changedFiles(before: Map<string,string>, after: Map<string,string>): string[]`: added, removed or modified.
  - `buildSystemPrompt(cfg: HarnessConfig, task: TaskSpec): string`. It mentions the visible test command, the available tools, "call finish when done", and the todo instruction only when `cfg.todo` is on.

- [ ] **Step 1: Failing tests:**
  - `invalid JSON args, toolRepair off → isError with "invalid JSON"`
  - `repairToolArgs fixes: code fence, trailing comma, single quotes, JSON embedded in prose`
  - `toolRepair on, unrepairable → isError containing the tool's schema and an example; trace has repaired:false`
  - `toolRepair on, repairable → tool runs; trace has repaired:true`
  - `unknown tool → isError listing available tool names`
  - `tool throws → isError, no rethrow`
  - `beforeToolCall deny → tool not run, isError with reason`
  - `afterToolResult can rewrite content`
  - `changedFiles detects add/modify/delete`
  - `prompt omits todo text when todo off`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 7: `runAgent`, the core loop (AUTHOR)

**Files:**
- Modify: `src/agent/loop.ts`
- Create: `tests/helpers/fake-model.ts`
- Test: `tests/loop.test.ts`

**Interfaces:**
- Consumes: `ModelClient`, `executeToolCall`, `snapshotDir`/`changedFiles`, `buildSystemPrompt`, `Tracer`, and `costOf` is not used here.
- Produces:
  - `runAgent(opts: { task: TaskSpec; runDir: string; config: HarnessConfig; model: ModelClient; tools: Tool[]; tracer: Tracer; hooks?: Hooks; temperature?: number; runVisibleTests: () => Promise<string> }): Promise<RunOutcome>`
  - `fakeModel(script: Array<{ content?: string; toolCalls?: Array<{ name: string; args: object }> }>): ModelClient & { requests: Msg[][] }`. Returns zeroed usage of `{promptTokens:100, cachedPromptTokens:0, completionTokens:10}` per call. If the script is exhausted it returns text only.
- Loop rules (spec 5.1 and 10.3):
  - The assistant message is appended exactly as received, with `tool_calls` and, when present, `reasoning_content`.
  - One `tool` message per call, carrying `tool_call_id`.
  - A `finish` call stops the run after its result is appended.
  - No tool calls stops with `no_tool_call`.
  - Step count > `maxSteps` stops with `max_steps`.
  - A model error after retries stops with `error`.
  - Snapshot before and after each step. If files changed: count `editsViaTool` if this step called `edit_file` or `write_file`, otherwise `editsViaBash`. If `config.testFeedback` is on, append `{source:'harness', role:'user', content:"Test results after your edit:\n"+output}`.
  - Usage is summed. Every message carries an `AgentMessage.source`, which is stripped before `model.chat`.

- [ ] **Step 1 (Claude):** Write the helper and the failing tests:
  - `stops on finish with steps=2`
  - `stops no_tool_call when model replies text`
  - `stops max_steps when model loops`
  - `tool message carries matching tool_call_id`
  - `source metadata never reaches model.chat`
  - `feedback injected only when testFeedback on and files changed`
  - `bash-made edit counts editsViaBash`
  - `usage summed across calls`
  - `model throws → stopReason error, no exception escapes`
  - `beforeModelCall hook sees AgentMessage[]`
- [ ] **Step 2 (Claude):** Write the skeleton with `// STEP 1` to `// STEP 7` (build the messages; loop; call the model; append; run the tools; check for finish; detect edits and feedback). Give the async/await and array refresher. Before the author writes any code, the author predicts: "what breaks if we forget `tool_call_id`?"
- [ ] **Step 3 (author):** Implement step by step, running `npx vitest run tests/loop.test.ts` each time.
- [ ] **Step 4:** All pass and `tsc` is clean. Claude reviews.
- [ ] **Step 5:** Add the DECISIONS.md and LEARNING.md entries ("explain the agent loop in 60 seconds" goes in as a quiz question). Commit.

### Task 8: Task format, grading, first 4 fixtures, `harnesslab run`

**Files:**
- Create: `src/tasks/tasks.ts`, `src/cli.ts` (`run` and `check-tasks`)
- Create: `tasks/{date-off-by-one, csv-quoted-fields, lru-cache-ttl, semver-compare}/`
- Test: `tests/tasks.test.ts`

**Interfaces:**
- Produces:
  - `loadTasks(root: string): TaskSpec[]`
  - `prepareRunDir(task: TaskSpec): Promise<string>`: copies `repo/` to `mkdtemp(os.tmpdir()/harnesslab-run-)`.
  - `grade(task: TaskSpec, runDir: string): Promise<{ passed: boolean; output: string }>`: copies runDir to a new temp grading dir, then copies `hidden/` into `__hidden__/` (overwriting), then runs `hiddenTestCmd` with `safeEnv` and a 60 s timeout.
  - `checkTasks(root): Promise<Array<{ id: string; failsOnRepo: boolean; passesOnSolution: boolean }>>`: the solution is `repo/` overlaid with `solution/`.
- `task.json` example: `{"id":"date-off-by-one","category":"bug","prompt":"…","visibleTestCmd":"node --test \"test/**/*.test.js\"","hiddenTestCmd":"node --test \"__hidden__/**/*.test.js\""}`
- CLI: `harnesslab run --task <id> [--model deepseek-chat] [--config full | --edit … --test-feedback on|off --todo on|off]` prints a live step log (tool name plus a short argument preview), then `PASS` or `FAIL`, steps, tokens and $. Trace file: `runs/adhoc/traces/<runId>.jsonl`.

- [ ] **Step 1: Failing tests:**
  - `grade fails on untouched repo and passes on solution overlay` (for each of the 4 tasks)
  - `grade still uses hidden tests when agent deleted test/ and wrote __hidden__/fake.test.js` (the hidden copy overwrites, and a planted fake that passes trivially is removed first: `__hidden__` is deleted before copying)
  - `prepareRunDir never contains hidden/ or solution/`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Write the 4 fixtures:
  - Each `repo/` has 2–4 source files, including one distractor, plus a partial visible test.
  - The hidden tests cover the full spec.
  - The prompt reads like a real issue.

  Implement `tasks.ts` and the CLI. `npm run check-tasks` prints a table: every row must show `failsOnRepo ✓ passesOnSolution ✓`.
- [ ] **Step 4:** Tests pass. Then the author predicts the outcome, and we make the **first real run**: `npx tsx --env-file=.env src/cli.ts run --task date-off-by-one --config full`. Read the trace together.
- [ ] **Step 5:** Commit. 🎉 Milestone: the agent works end to end.

### Task 8b: Pilot gate (spec §12.4)

- [ ] **Step 1:** Write 4 more fixtures (8 in total, two per category).
- [ ] **Step 2:** The author predicts, then runs `baseline` vs `full` with k = 5 on `deepseek-chat` for the 8 tasks. Use a temporary script that calls `runAgent` and `grade` directly, or the bench once Task 11 exists. If the bench isn't ready, write a minimal loop in `scripts/pilot.ts`.
- [ ] **Step 3:** Compute the per-task deltas. If no switch shows an effect whose CI excludes 0, stop and discuss with the author (make the tasks harder, try a weaker model setting, or reframe the story). Record the outcome in DECISIONS.md. Commit.

### Task 9: Remaining 16 fixtures and calibration

**Files:** Create the remaining fixtures under `tasks/` to reach 24 in total, **6 per category**. The names below are the first 12, and the builder adds 3 more per category in the same style.

Category mix (spec 5.4):
- bug: date-off-by-one, csv-quoted-fields, money-rounding, pagination-last-page
- feature: lru-cache-ttl, event-emitter-once, token-bucket, cli-verbose-flag
- refactor: split-config-module, extract-validators (hidden tests import the new module paths)
- spec: semver-compare, roman-strict (the full rules are in the prompt; visible tests cover about half)

- [ ] **Step 1:** Write the fixtures.
- [ ] **Step 2:** `npm run check-tasks`. Expected: 24/24 rows ✓.
- [ ] **Step 3:** Calibration: run `baseline` once on all 12 with `deepseek-chat`. Target pass is 30–60%. If it's above 80%, make the hardest tasks harder (more files, subtler spec); if it's below 15%, clarify the prompts. Record the changes in DECISIONS.md.
- [ ] **Step 4:** Commit.

### Task 10: Statistics, including `wilson` (AUTHOR)

**Files:** Create `src/report/stats.ts` · Test `tests/stats.test.ts`

**Interfaces:**
- Produces:
  - `wilson(successes: number, n: number, z = 1.96): Interval` (**AUTHOR**). `n = 0` → `{mean:0, lo:0, hi:1}`.
  - `rng(seed: number): () => number` (mulberry32)
  - `clusterBootstrap(byTask: number[][], iters = 2000, seed = 1): Interval`: each inner array holds one task's trial outcomes (0/1). Resample tasks with replacement, average all their trials, and take the 2.5/97.5 percentiles.
  - `passHatK(byTask: number[][]): number`: the fraction of tasks where every trial is 1.
  - `pairedDelta(a: number[][], b: number[][], iters = 2000, seed = 1): Interval`: the per-task mean difference (a − b), task-bootstrapped. Tasks are aligned by index.

- [ ] **Step 1 (Claude):** Failing tests:
  - `wilson(8,10) ≈ {mean:0.8, lo:0.490, hi:0.943}` (±0.001)
  - `wilson(0,10).lo === 0`
  - `wilson(0,0)`
  - `clusterBootstrap all-ones → {1,1,1}`
  - `clusterBootstrap is deterministic for a seed`
  - `cluster CI is wider than wilson for perfectly correlated trials [[1,1,1],[0,0,0]]×6` (this is the teaching point)
  - `passHatK([[1,1,1],[1,0,1]]) === 0.5`
  - `pairedDelta identical → mean 0`
- [ ] **Step 2 (Claude):** Write the `wilson` skeleton with the formula written as a comment in plain math, plus 4 STEP comments. Implement the rest.
- [ ] **Step 3 (author):** Implement `wilson`.
- [ ] **Step 4:** All pass. Add a LEARNING.md entry on why the cluster CI is wider (correlated trials mean less independent evidence).
- [ ] **Step 5:** Commit.

### Task 11: Bench runner (matrix, budget, resume, contamination, pool)

**Files:** Create `src/runner/bench.ts`, `src/runner/contamination.ts`; add `bench` to `src/cli.ts` · Test `tests/bench.test.ts`, `tests/contamination.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `planMatrix(tasks: TaskSpec[], models: ModelSpec[], configs: HarnessConfig[], k: number): Array<{ taskId: string; model: string; config: string; trial: number }>`. Task-major order (task outermost, then model, then config, then trial).
  - `estimateCost(cells, models, perRun = { prompt: 80_000, cachedShare: 0.8, completion: 4_000, reasonerCompletionMultiplier: 3 }): number`
  - `runBench(opts: { benchId: string; tasks; models; configs; k; concurrency: number; maxUsd: number; dryRun: boolean; apiKey: string; makeClient?: (m: ModelSpec) => ModelClient }): Promise<RunRecord[]>`
  - `isContaminated(events: Array<Record<string, unknown>>, markers: string[]): boolean`. Markers are `hidden/`, `solution/`, `__hidden__`, and the absolute `tasks/` path.
- Behaviour:
  - Before running, print the cell count and the estimate. If the estimate exceeds `maxUsd`, throw `BudgetError` and run nothing. `dryRun` prints and returns `[]`.
  - Records are appended to `runs/<benchId>/results.jsonl`, with traces in `runs/<benchId>/traces/`.
  - On start, existing records are read and their cells (`taskId+model+config+trial`) are skipped.
  - Use a hand-written promise pool capped at `concurrency` (default 4) that preserves task-major dispatch.
  - A contaminated run becomes `passed:false, contaminated:true`.

- [ ] **Step 1: Failing tests** (fake clients; no network):
  - `planMatrix order is task-major and size = tasks×models×configs×k`
  - `budget over → BudgetError, zero runs, no results file`
  - `dryRun returns [] and writes nothing`
  - `resume: pre-seeded results.jsonl with 3 cells → those 3 not re-run, total records = full matrix, no duplicates`
  - `pool never exceeds concurrency` (track in-flight count)
  - `transient 429 from fake client mid-bench → run still recorded` (the retry lives in `createModelClient`, so this test wraps a fake in it)
  - `contaminated trace → passed false`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. CLI: `harnesslab bench --models deepseek-chat,deepseek-reasoner --configs default --k 3 --concurrency 4 --max-usd 5 [--dry-run] [--bench-id <id>]`
- [ ] **Step 4:** Run. Expected: PASS. Then `bench --dry-run` with the real config prints the estimate. Show it to the author.
- [ ] **Step 5:** Commit.

### Task 12: Report and trace viewer

**Files:** Create `src/report/report.ts`, `src/show.ts`; add `report` and `show` to the CLI · Test `tests/report.test.ts`

**Interfaces:**
- Produces:
  - `buildReport(records: RunRecord[], k: number): ReportData`
  - `renderMarkdown(d: ReportData): string`
  - CLI `harnesslab report --bench-id <id>` writes `runs/<id>/REPORT.md` and `runs/<id>/report.json`, and copies `report.json` to `site/public/report.json`.
  - CLI `harnesslab show <traceFile>` prints a readable transcript: step number, tool, short args, short result, then the final verdict.
- Table columns, in this order:
  `model | config | pass@1 (95% CI, task bootstrap) | Wilson (naive) | pass^k | Δ vs full | $/task | steps | tokens | p50 time | bash-edit % | contaminated`
- Below the table: a per-task grid (rows = tasks, columns = model/config, cells = `k_passed/k`) and the stop-reason counts.

- [ ] **Step 1: Failing tests:**
  - `rows sorted by model then DEFAULT_CONFIGS order`
  - `full row has deltaVsFull null`
  - `perTask rates correct for a hand-built 2-task fixture`
  - `markdown contains header row and one row per (model,config)`
  - `report.json validates against ReportData shape` (a key check)
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 13: Full bench and README

**Files:** Create `README.md`; copy the final `REPORT.md` into `docs/results/2026-12-<dd>.md`

- [ ] **Step 1:** The author predicts which switch matters most. Then run the full bench (after the dry run shows ≤ $5).
- [ ] **Step 2:** Run `report`. Interpret it together: which differences sit outside their CIs, and which don't.
- [ ] **Step 3:** README sections, in order:
  - the one-liner
  - **the real results table**
  - what each switch does
  - quickstart (with `.env.example`)
  - how grading works and why it can't be gamed, **plus the isolation limitation**
  - the statistics method
  - limitations (12 tasks, JS-only, best-effort sandbox)
  - related work, citing the harness-engineering papers and mini-swe-agent, with no novelty claim
  - roadmap: repo-map and compaction switches, Python tasks, OTel export, a local model row, taintloop
  - a "how this was built" section: which parts the author wrote and which Claude wrote

  Every citation is opened and checked before it goes in.
- [ ] **Step 4:** The author answers the LEARNING.md quiz end to end.
- [ ] **Step 5:** Commit. With the author's OK, create the GitHub repo (`gh repo create`) and push.

### Task W: Black-hole website (runs in parallel; Claude-built)

**Files:** Create `site/` (`index.html`, `src/main.ts`, `src/blackhole.ts`, `src/shaders/*.glsl`, `src/styles.css`, `public/report.json` placeholder, `vite.config.ts`, its own `package.json`)

**Interfaces:**
- Consumes: the `ReportData` JSON at `site/public/report.json`, in exactly the shape defined in `src/types.ts`. The placeholder sets `generatedAt: "placeholder"`, and the site shows a visible "sample data" badge while that is the value.

- [ ] **Step 1:** Read the frontend-design skill. Visual direction:
  - near-black space background
  - a full-viewport WebGL black hole: a raymarched Schwarzschild-style lensing shader with an accretion disk (Doppler-brightened on one side), a photon ring and a starfield bent by the lensing
  - scroll-driven: content "falls in" toward the event horizon
  - restrained typography (one display face and one mono face)
  - `prefers-reduced-motion` and no-WebGL fall back to a static rendered image, saved by a capture script
- [ ] **Step 2:** Sections:
  - hero (name, one-liner, a GitHub button)
  - "the loop": animated orbit diagram of model → tool → observation
  - "the switches": the 3 cards
  - **results**: a table plus a bar chart with CI whiskers, read from `report.json`
  - methodology
  - quickstart (copy buttons)
  - footer
- [ ] **Step 3:** `cd site && npm run build` succeeds. Lighthouse performance ≥ 85 on desktop. 60 fps on the M1 (shader resolution scales down if frame time > 20 ms). Layout works at 375 px width.
- [ ] **Step 4:** Show it to the author in the preview, then iterate on their feedback.
- [ ] **Step 5:** Commit. Deployment to GitHub Pages happens in Task 13 Step 5, with the author's OK.

---

## Execution order

1 → 2 → 3 → 4 → 5 (author) → 6 → 7 (author) → 8 → 8b (pilot gate) → 9 → 10 (author) → 11 → 12 → 13. **Task W runs in parallel from Task 2 onward**: it touches only `site/` and depends only on the `ReportData` type.

### Task 14 (stretch): `harnesslab export --format aider`

- [ ] Map the best config from a bench to Aider model settings (`edit_format: diff` for search-replace, `whole` for whole-edit). Unmapped switches (todo, feedback, repair) are listed as comments. Test: a fixture `ReportData` produces the expected YAML. Commit.
