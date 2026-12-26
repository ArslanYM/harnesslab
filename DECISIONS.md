# Decisions

Each entry: what we chose, what we rejected, and why.

## D1 · DeepSeek API facts (spike, 2026-12-26)
- **Models:** the account lists `deepseek-flash` (served by DeepSeek-V4.1-Flash-1214) and `deepseek-v4-pro` (DeepSeek-V4-Pro-0813). The legacy names `deepseek-chat` and `deepseek-reasoner` still answer, but they aren't documented, so **we use the current IDs**.
- **Tool calling works on both models**, including in thinking mode (thinking is on by default). The response format is OpenAI-style `tool_calls[{id, type:"function", function:{name, arguments}}]`, where `arguments` is a JSON *string*.
- **`reasoning_content` must be sent back.** When a request includes `tools`, every earlier assistant message's `reasoning_content` has to be passed back unchanged, or the API returns a 400 (from DeepSeek's thinking-mode guide). So the loop stores the assistant message exactly as received.
- **Usage fields:** DeepSeek returns both `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens` *and* the OpenAI-style `prompt_tokens_details.cached_tokens`. The client prefers the DeepSeek fields and falls back to the OpenAI ones. `completion_tokens` includes the reasoning tokens.
- **Thinking toggle:** `extra body {"thinking":{"type":"enabled"|"disabled"}}`, with effort set by `reasoning_effort: low|high|max`. Temperature is ignored in thinking mode.
- **Prices (USD per 1M tokens, PEAK, checked 2026-12-26 at api-docs.deepseek.com/quick_start/pricing).** Off-peak is half price. Peak hours are 01–04 and 06–10 UTC, Monday to Friday.
  | model | input hit | input miss | output |
  |---|---|---|---|
  | deepseek-flash | 0.006 | 0.30 | 1.20 |
  | deepseek-v4-pro | 0.044 | 1.32 | 3.96 |
  We budget at peak prices, so estimates err high.

## D2 · Comparison rows
Ruling (Task 1): the table rows are **deepseek-flash with thinking off**, **deepseek-flash with thinking on**, and **deepseek-v4-pro**. Comparing flash with and without thinking is itself a "harness vs. model" question, and v4-pro serves as the stronger reference row. To make this work, `ModelSpec` gains an optional `extraBody` field, which the original plan did not have.

## D3 · Pilot gate (2026-12-26): FAILED, the tasks are too easy
Setup: deepseek-flash, `full` vs `baseline`, 8 tasks (2 per category), k=5, 80 runs, $0.71, 8.5 min.

| config | pass@1 [95% CI] | pass^5 | Δ vs full | $/task | steps | tokens |
|---|---|---|---|---|---|---|
| full | 90% [75–100] | 75% | — | $0.0101 | 16.1 | 121k |
| baseline | 93% [78–100] | 88% | +2 [0, +7] | $0.0076 | 12.8 | 84k |

- **Ceiling effect:** 7 of 8 tasks passed 5/5 under both configs. A switch can't show an effect when everything already passes. The gate rule (spec §12.4) says stop: no Δ has a CI excluding 0.
- **Still a real finding:** on easy tasks, the bare loop is just as good and **25% cheaper** (fewer steps, fewer tokens). The extras cost tokens, and here they bought nothing.
- **Bugs found and fixed:** both "contaminated" runs were false alarms (a glob task legitimately writes paths like `hidden/a.log`), and the text guard blocked 67 honest commands (JS regex literals read as absolute paths). Markers are now tied to the real task layout, and with the OS sandbox on the text guard only checks grading-layout patterns. `glob-match` (2/5 in both configs) may have been hurt by those denials.
- **Next:** make the benchmark discriminating, aiming for `full` at roughly 30–70% so effects have room to show. Options: harder tasks (multi-file, larger repos, edge cases the visible tests don't cover), a weaker model row, a tighter step budget. Decided in D4: harder tasks.

## D4 · Harder tasks (2026-12-26)
Chose **harder tasks** over a weaker model or a tighter step budget, because they keep the question about the harness rather than about the model. Added 24 multi-file tasks (6 per category: bugs spread across modules, features touching several files, spec implementations, module splits), for 48 in total. All pass `check-tasks`.

Calibration on the 24 new tasks (deepseek-flash, `full`, k=2, 48 runs, $0.83):
- **77% pass@1 [63–90].** Better than the easy set's ceiling, but still high.
- **5 tasks passed 1 of 2** (cache-tag-invalidation-feature, inline-parser-spec, ledger-audit-query-language, router-middleware-bugs, template-expression-evaluator-spec) and **3 failed both** (dag-scheduler-spec, liquid-engine-split-monolith, template-strict-undefined-locations). The other 16 passed both, so they leave little room for a switch to show an effect with `full`.
- **17 of 48 runs hit the 25-step limit**, so step budget is a real factor on harder work.
- **Cost was 1.7× the dry-run estimate** ($0.017 per run against about $0.010). The guard adapted from observed costs and stayed under its cap. The README's example cap was raised to $15 for this reason.

## D5 · Launch v1 before the first full bench (2026-12-26)
The author chose to ship v1 as a tool first. The README and website say plainly that no benchmark results are published yet; the website's bench section shows clearly labelled sample numbers, and its hero replays a real, passing run. The next step is a `full` vs `baseline` gate on the discriminating tasks, then the full bench.

## D6 · npm package: fixtures from the package, user data from the working folder (2026-12-26)
v1.1 ships as `npx harnesslab`: one esbuild bundle (`dist/cli.js`, `openai` external) plus `tasks/`. The task fixtures are read from the package (found by walking up to the `package.json` named `harnesslab`, so the same code works from `src/` and `dist/`). Everything the user owns, `.env` and `runs/`, lives in the current working directory; `./.env` wins over an exported `HARNESSLAB_API_KEY`. The sandbox denies both the package and the working folder to agent commands, and `run`/`bench` refuse to start from a folder that contains the temp dir or the node install (such as `/`), because denying it would break every command. The website's `report.json` is only written from a checkout, where `site/` exists.

## D7 · First full bench (2026-12-26)
`v1-full`: deepseek-flash, all 48 tasks, 6 configs, k=3, so 864 runs. It took 68 minutes and cost $10.43 (the dry run estimated $8.63), with 0 errors and 0 contaminated runs. `full` scored 93% [88–97], higher than the 77% calibration on the hard half, because the easy 24 tasks are near the ceiling.
- **Test feedback:** −9 pp [−17, −3]. It is the only Δ that excludes zero.
- **Plan tool:** dropping it is free in accuracy (+1 [−4, +8]) and 12% cheaper, with 13.7 against 16.8 steps. `export` picks `no-todo`.
- **Whole-file edits** (−5 [−10, 0]) and **no tool repair** (−3 [−8, +1]) lean negative but are not significant.
- 35 of 144 `full` runs hit the 25-step limit. Discriminating tasks are concentrated in the hard set: dag-scheduler-spec, glob-match, inline-parser-spec, ledger-account-holds, ledger-audit-query-language, liquid-engine-split-monolith and the template-* specs.
- Results are copied to `results/v1-full/` (report, report.json, results.jsonl; traces stay local at 83 MB). The website's `report.json` now holds these numbers and the sample badge is gone. Next: the thinking and V4 Pro rows.

## D8 · npm name: `@arslanym/harnesslab` (2026-12-26)
npm refused to publish `harnesslab` because it is "too similar" to an existing, unrelated package, `harness-lab`; npm ignores punctuation when it compares names. The author chose the scoped name `@arslanym/harnesslab`, which npm itself suggested and which is guaranteed to be accepted. The project, repo, website and the installed command all stay `harnesslab`. Users run `npx @arslanym/harnesslab …`, or `npm install -g @arslanym/harnesslab` and then `harnesslab …`. `findPackageRoot` accepts both names, so older checkouts still work.

## D9 · Providers in v1.2 (2026-12-26)
Any model, one key per provider. Background and sources: `docs/research/multi-provider.md`.
- **Two transports.** The OpenAI-compatible client with a few quirk flags, and a native Anthropic Messages adapter over plain `fetch` (no new dependency, and the raw blocks and usage stay ours). Anthropic's OpenAI-compatible endpoint was rejected: it has no prompt caching, which would inflate Claude's $/task. The internal format stays OpenAI chat format; Claude's own blocks travel on the assistant message and are sent back unchanged, so the loop has no provider branches.
- **Claude gets no temperature and no refusal fallback.** API version 2026-10-21 rejects sampling parameters, and a fallback would score another model's answer.
- **A vendor's key only goes to that vendor.** `harnesslab.models.json` is read from the working folder, which may be someone else's repo, so an entry can't send `OPENAI_API_KEY` (or `HARNESSLAB_API_KEY`) to another host. A gateway needs a variable of its own. Variable names must end in `_API_KEY`, so a file can't pick up `AWS_SECRET_ACCESS_KEY` either.
- **`./.env` first, for every name.** An old `.env` with `HARNESSLAB_API_KEY` beats an exported `DEEPSEEK_API_KEY`, as it did in 1.1.
- **No price, no run.** Order: the user's entry, a dated built-in price, then OpenRouter's catalog for `openrouter/*`. The catalog shows the cheapest host, so for those models the recorded cost is OpenRouter's own `usage.cost`.
- **Resume refuses a changed model but keeps the old price.** `id`, `baseURL`, `headers`, `extraBody` and `quirks` change what the model answers. The price doesn't, so a resumed bench keeps the one it started with and says so.
- **Cost is metered per call,** because long-prompt tiers depend on one request's length, not on the run's total.
