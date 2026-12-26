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
- **Next:** make the benchmark discriminating, aiming for `full` at roughly 30–70% so effects have room to show. Options: harder tasks (multi-file, larger repos, edge cases the visible tests don't cover), a weaker model row, a tighter step budget. Decision pending with the author.
