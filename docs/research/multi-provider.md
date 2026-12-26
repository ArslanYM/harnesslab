# Multi-provider support for harnesslab: research brief

Researched 2026-12-26. Prices are per 1M tokens in USD, written as input / cache hit / output unless noted. Every compatibility claim comes from provider docs. **No live API calls were made**, so every "works" below means "should work according to the docs" until a smoke run confirms it. Bench costs are **estimates**.

---

## 1. Verdict

Yes, do it, and keep the scope narrow. A harness feature that helps one model may not help another, and a "profiler for cheap models" that only profiles DeepSeek can't show that. The cheap tier now includes OpenAI, Anthropic, Alibaba, Z.ai, Google and MiniMax, several of them at $0.10–$0.15 input. Recent work also says the harness shifts agent results as much as the model does, while public leaderboards keep one harness per model. That leaves a gap: for model X, which harness features help, with paired CIs and $/task. Most of the work is a user model file plus per-provider keys and a few quirk flags. Only Anthropic needs a native adapter to be fair.

Evidence:
- "Stop Comparing LLM Agents Without Disclosing the Harness" (Zhang et al., arXiv 2605.23950, May 2026) argues that harness-induced variance can substantially exceed model-induced variance, and that changing the harness can flip which model ranks higher. https://arxiv.org/abs/2605.23950
- "The Scaffold Effect in Coding Agents" (ICML 2026 workshop) ran Qwen 3.6 Plus and MiniMax M2.5 through Goose, OpenCode and OpenHands-SDK. Pass-rate gaps were 0–8 pp, mostly not significant under paired bootstrap, while tokens per solved task differed by up to 40x. That is harnesslab's own method, and it supports reporting cost next to pass rate. https://icml.cc/virtual/2026/82739
- LangChain moved deepagents-cli from 52.8 to 66.5 on Terminal-Bench 2.0 by changing only the system prompt, tools and middleware, with gpt-5.2-codex held fixed. The figure is self-reported. https://langchain.com/blog/improving-deep-agents-with-harness-engineering
- The Aider polyglot leaderboard uses 225 Exercism tasks, has no CIs and was last updated 2025-11-20. https://aider.chat/docs/leaderboards/

## 2. Where things stand today

**What works:**
- `src/model.ts` already talks to any Chat Completions endpoint through the openai SDK.
- The loop pushes the assistant message back verbatim. That already meets the hardest cross-provider rule: return reasoning fields unchanged (DeepSeek `reasoning_content`, OpenRouter `reasoning_details`, Qwen, GLM, MiniMax, Kimi, and Mistral's thinking chunks).
- `normalizeUsage` reads DeepSeek's hit/miss fields and OpenAI's `prompt_tokens_details.cached_tokens`. OpenRouter, Qwen and xAI use the OpenAI field.
- The request never sends `max_tokens`, `tool_choice` or `parallel_tool_calls`, which avoids most incompatibilities.

**What doesn't work:**
- **Npm users can't add a model.** `harnesslab.config.ts` is bundled into `dist/cli.js`, and `findModel` only knows the three DeepSeek rows.
- **One key for everything.** `HARNESSLAB_API_KEY` is used for every model, so one bench can't mix providers.
- **Temperature is always forwarded when set** (`src/model.ts:71-72`). Claude 4.7+ returns 400 for temperature below 1, or when temperature and top_p are both sent. Kimi K3 and MiniMax fix temperature at 1.
- **`Price` has no cache-write rate and no prompt-length tiers.** Anthropic charges 1.25x input for 5-minute cache writes, and OpenAI lists cache-write prices. Haiku 5.5 changes price above 100K prompt tokens, gpt-6-luna above 272K, and Qwen has 32K/128K/256K tiers on some models.
- **`ModelResponse.content` is typed `string | null`.** Mistral returns an array of chunks when reasoning is on.
- **Run ids embed the model label** (`src/runner/run-one.ts:32-38`). A label like `openrouter/qwen/...` would create nested trace folders.
- **`export` looks models up in the bundled config,** so it can't export a bench of a user-added model.
- **The Aider export only special-cases ids starting with `deepseek`** (`src/export/aider.ts:31`). Every other id is written bare.
- **`isThinking()` treats any model without DeepSeek's `thinking: disabled` as a reasoning model.** That is wrong for other providers.

**The website claim.** The brief said the site promises "any OpenAI-compatible model is one config line". I could not find that string anywhere under `site/` in the current checkout. README.md:123 already says the truth: npm runs the three DeepSeek rows only, custom endpoints need a source checkout and use one `HARNESSLAB_API_KEY`, and per-provider models are "planned for v1.2" (commit ea2849d). **Check the deployed site and `dist/`** before assuming it's fixed everywhere.

## 3. Provider table

"Config only" means a model entry (baseURL, id, key env var, price, extraBody) is enough once the config can be loaded at runtime and keys are per provider.

| Provider | Works with config only? | Adapter needed | Notable quirk | Cheap coding model + price |
|---|---|---|---|---|
| **DeepSeek** (reference) | Yes (today) | None | Thinking is **on by default** now; the non-think row must keep sending `thinking:{type:'disabled'}`. With any tools in the request, `reasoning_content` must be echoed or you get a 400. Peak is 01:00–04:00 and 06:00–10:00 UTC on weekdays; every other hour is half price. [1][2] | deepseek-flash (V4.1-Flash-1214): $0.30 / $0.006 / $1.20 at peak [1] |
| **OpenAI** | Yes for gpt-6-luna and gpt-5.6-luna **with `reasoning_effort:'none'`** | Responses API, but only to bench luna models with reasoning on and tools | Model page: "Chat Completions supports function calling only with reasoning_effort set to none." The default is medium. No reasoning text comes back on Chat Completions. Cache writes are priced at $0.125 (30m) / $0.25 (12h). gpt-5.4-nano is **deprecated**, so don't target it. [3][4][5] | gpt-6-luna: $0.10 / $0.01 / $0.50; above 272K, $0.20 / $0.02 / $0.75 [3] |
| **Anthropic Claude** | Works functionally through `https://api.anthropic.com/v1/`, but **not fairly** | **Native Messages API** | The compat layer is "not considered a long-term or production-ready solution". It has no prompt caching, no thinking output, and empty `prompt_tokens_details` and `completion_tokens_details`. It ignores `strict`, `reasoning_effort` and `seed`. Temperature below 1 returns 400 on 4.7+. Claude 5+ thinks by default. Org-scoped keys need the `anthropic-workspace-id` header. [6] | claude-haiku-5-5: $0.10 / $0.01 / $0.50, 5m write $0.125, up to 100K prompt tokens (cache reads and writes count). Above that the whole request is $0.50 / $0.05 / $2.50. [7] |
| **Alibaba Qwen** (Model Studio intl) | Yes | None | Base `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`. Keys only work in their own region. Toggle thinking with `enable_thinking`. Usage has `cached_tokens` and `cache_creation_input_tokens`. Some open models only allow streaming, so avoid them. Don't use the Coding Plan endpoint. [8][9][10] | qwen3.8-flash: $0.15 in / $0.47 out up to 1M. For the cached price, use the console (OpenRouter lists $0.016); the generic 20% rule doesn't apply to this model. [10][11] |
| **Z.ai GLM** | Yes | None | Base `https://api.z.ai/api/paas/v4/`. GLM-5.3-Flash always thinks. Return `reasoning_content` unmodified. Coding Plan keys return 401 on this endpoint. [12][13] | GLM-5.3-Flash direct: $0.15 / $0.03 / $0.50 (OpenRouter's catalog row shows $0.075 / $0.015 / $0.25) [12][14] |
| **Google Gemini** | Probably; **test first** | None, if thought signatures survive the echo | Base `https://generativelanguage.googleapis.com/v1beta/openai/`. Reasoning can't be turned off on Gemini 3/4. The docs say Gemini 3 "supports OpenAI compatibility for thought signatures" but don't name the field. Cache storage is billed hourly. Forum reports describe tool-call failures on newer Flash models. [15][16] | gemini-2.5-flash-lite: $0.10 / $0.01 / $0.40. gemini-3.8-flash: $0.75 / $0.075 / $3.75, **doubling on 2027-01-01** [16] |
| **MiniMax** | Yes, if temperature isn't sent | None | Base `https://api.minimax.io/v1`. Temperature is fixed at 1. The docs disagree on where reasoning comes back (`reasoning_content` vs `<think>` in content); test it. [17] | MiniMax-M3.1-Flash: $0.15 / $0.015 / $0.60 [18] |
| **Moonshot Kimi** | Yes, if temperature isn't sent | None | K3 always thinks. temperature, top_p and n are fixed. It may return several tool_calls even with parallel calls disabled. **Official price tables render empty**, so prices are unverified. kimi-k3.2-flash is not on Moonshot's own API yet. [19][20] | No verified cheap first-party model |
| **Mistral** | Only Small/Medium with `reasoning_effort:'none'` | Content-array normalizer (small) | `none` exists only for mistral-small-2603 and mistral-medium-3-5. Large 4 always returns thinking/text chunks. [21] | Mistral Small 4: $0.15 / $0.60 [22] |
| **Groq** | Yes | None | Reasoning models with tools need `reasoning_format:'parsed'` or `'hidden'`, because `raw` with tools returns 400. Reasoning comes back in `message.reasoning`. [23] | openai/gpt-oss-20b: $0.17 / $0.36 (from the models page; not re-checked) [24] |
| **xAI Grok** | Works today | Responses adapter, long term (low priority) | Chat Completions is officially deprecated as "strictly worse" than Responses. Not cheap. [25] | grok-4.3: $1.25 / $0.20 / $2.50 (not re-checked) [26] |
| **OpenRouter** | Yes, but **pin the provider** | None (send the provider pin in extraBody) | One model id is served by 69 endpoints, priced $0.02–$0.90 input with fp4/mxfp4/fp8 quantizations. Pin with `provider:{order:[...], allow_fallbacks:false, require_parameters:true}` (an `only` field also exists). Usage includes `cost` and `cached_tokens`; `cache_write_tokens` appears only on explicit-cache models. [27][28][29] | Any of the above. Prices must come from the **endpoint**, not the catalog row (see section 7). |
| **Together / Fireworks** | Yes | None | Model ids are namespaced. Reasoning comes back in `reasoning` or `reasoning_content`; echo it under the same key. [30][31] | Fireworks GPT OSS 120B: $0.15 / $0.015 / $0.60 (not re-checked) [32] |
| **Local** (Ollama, vLLM, llama.cpp, LM Studio) | Yes, if a missing key and a $0 price are accepted | None | llama.cpp needs `--jinja`, and some Qwen3 builds put tool calls inside reasoning (workaround `--reasoning off`). vLLM moved reasoning to `message.reasoning`. [33][34][35] | $0 |

Sources: [1] https://api-docs.deepseek.com/quick_start/pricing [2] https://api-docs.deepseek.com/guides/thinking_mode [3] https://developers.openai.com/api/docs/pricing [4] https://developers.openai.com/api/docs/models/gpt-6-luna.md [5] https://developers.openai.com/api/docs/models/gpt-5.4-nano.md [6] https://platform.claude.com/docs/en/api/openai-sdk [7] https://platform.claude.com/docs/en/about-claude/pricing [8] https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope.md [9] https://www.alibabacloud.com/help/en/model-studio/deep-thinking.md [10] https://www.alibabacloud.com/help/en/model-studio/model-pricing [11] https://www.alibabacloud.com/help/en/model-studio/context-cache [12] https://docs.z.ai/guides/overview/pricing [13] https://docs.z.ai/guides/capabilities/thinking-mode [14] https://openrouter.ai/api/v1/models [15] https://aistudio.google.com/docs/openai [16] https://aistudio.google.com/docs/pricing [17] https://platform.minimax.io/docs/api-reference/text-openai-api.md [18] https://platform.minimax.io/docs/guides/pricing-paygo.md [19] https://platform.kimi.com/docs/guide/kimi-k3-quickstart.md [20] https://platform.kimi.com/docs/pricing/chat.md [21] https://docs.mistral.ai/capabilities/reasoning [22] https://docs.mistral.ai/inference/pricing [23] https://console.groq.com/docs/reasoning [24] https://console.groq.com/docs/models [25] https://docs.grok.com/developers/model-capabilities/legacy/chat-completions.md [26] https://docs.grok.com/docs/models [27] https://openrouter.ai/docs/guides/routing/provider-selection [28] https://openrouter.ai/api/v1/models/deepseek/deepseek-v4.1-flash-1214/endpoints [29] https://openrouter.ai/docs/use-cases/usage-accounting [30] https://docs.together.ai/docs/openai-api-compatibility [31] https://docs.fireworks.ai/tools-sdks/openai-compatibility [32] https://fireworks.ai/pricing [33] https://docs.ollama.com/api/openai-compatibility [34] https://docs.vllm.ai/en/v0.29.0/features/reasoning_outputs/ [35] https://github.com/ggml-org/llama.cpp/issues/20809

## 4. Recommended design

**The choice:** keep the OpenAI-compatible transport as the default adapter, and add one native Anthropic Messages adapter. On top of that, add three things:
- a user model file, `harnesslab.models.json`, in the folder harnesslab runs from
- built-in provider presets, each with its own key env var
- a `--model provider/model-id` syntax

The first path segment is the preset. Everything after the first slash is the provider's own id, so OpenRouter's nested ids keep working: `openrouter/z-ai/glm-5.3-flash`. The existing labels (`deepseek-flash`, `deepseek-flash-think`, `deepseek-v4-pro`) stay as aliases.

**Why:** the profiler needs three things that abstraction layers hide:
- the raw tool-call JSON string, to measure tool repair
- the byte-exact assistant message, for the reasoning echo
- the raw usage fields, for cache accounting

Two thin adapters of about 150 lines each keep all three under harnesslab's control. The internal message format stays OpenAI chat format. The Anthropic adapter converts both ways and keeps native thinking and tool_use blocks in a private field, so `src/agent/loop.ts` doesn't change.

**Registry entry:** `{label, provider, id, baseURL?, apiKeyEnv?, extraBody?, headers?, quirks?, price?}`. The quirk flags:
- `temperature: 'send' | 'omit'` (default omit)
- `maxTokensParam`
- `reasoning: 'echo' | 'strip'`
- `thinking` (true or false, used for labelling and estimates instead of `isThinking()`)
- `structuredToolArgs`

Rules for the file:
- Use JSON, not TS. Loading TS from the bundle would need a runtime loader, and a data file can't run code.
- Reject a literal `apiKey` field.
- Require https except for localhost.

**Prices resolve in this order:**
1. User override.
2. Built-in preset.
3. The OpenRouter **endpoint** price for the same serving provider, with `pricing.overrides` parsed (time windows and `min_prompt_tokens` tiers).
4. LiteLLM's price JSON.
5. Otherwise refuse to run without `--price`.

Record the price used and its source in every bench.

**Rejected alternatives:**
- **Vercel AI SDK:** well maintained, but it parses tool args, rebuilds assistant messages and hides raw usage. That breaks the `no-repair` measurement and the DeepSeek echo.
- **LiteLLM proxy:** a Python server, which breaks "npx harnesslab, nothing to install".
- **token.js:** last published 2025-04-21; looks unmaintained.
- **OpenRouter as the only path:** unpinned routing changes the weights and quantization between runs. Keep it as a first-class preset, not the default.
- **Anthropic via the compat layer only:** no caching and no thinking tokens, so Claude's $/task would be inflated. Keep it as an `anthropic-compat` fallback that prints a warning.

## 5. Phased plan for v1.2 (after v1.1 ships)

Effort is an estimate, about 7–10 developer days in total.

**P0: groundwork (~0.5 day)**
- `src/runner/run-one.ts`: slugify `runIdFor` labels (`provider__model-id`).
- `src/runner/bench.ts`: write `runs/<bench>/manifest.json`. It records, per model: provider, id, the `model` value the server returned, baseURL host, quirks, extraBody, the provider pin, the price and its source, the reasoning mode, and the harnesslab version. Refuse to resume a bench if a model's spec hash changed.
- `src/cli.ts`: make `export` read the model spec from the manifest instead of `findModel`.
- Check the deployed site copy (see section 2).
- *At the end:* nothing new for users, but results now record exactly what was run.

**P1: registry, presets, keys, OpenAI-compatible quirks (~2.5–3 days)**
- `src/types.ts`:
  - `ModelSpec` gains `provider`, `apiKeyEnv`, `quirks` and `priceSource`.
  - `Price` gains `cacheWrite?`, `tiers?` (by prompt length) and `source`.
  - `Usage` gains `cacheWriteTokens`, `reasoningTokens` and `providerCostUsd`.
  - `content` is normalized to a string for traces.
- New `src/providers/presets.ts`: per provider, the baseURL, key env var (`DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DASHSCOPE_API_KEY` plus a `DASHSCOPE_BASE_URL` override, `ZAI_API_KEY`, `OPENROUTER_API_KEY`, ...), default quirks and Aider prefix.
- New `src/providers/registry.ts`: load and validate `harnesslab.models.json`, parse `provider/id`, keep the legacy aliases.
- New `src/providers/pricing.ts`: resolution order as in section 4. Catalogs are cached in `~/.cache/harnesslab` for 24h.
- `src/model.ts` moves to `src/providers/openai-compat.ts` and applies the quirks. Retry logic moves to `src/providers/retry.ts`. Usage parsing adds cache writes, reasoning tokens and OpenRouter `usage.cost` (with drift from the computed cost reported).
- `harnesslab.config.ts`: keep `DEFAULT_CONFIGS`; `MODELS` become preset aliases. The non-think DeepSeek alias keeps `thinking:{type:'disabled'}`.
- `src/cli.ts`: `keyFor(spec)`. `HARNESSLAB_API_KEY` stays as a fallback **for the deepseek preset only**, and is never sent to other hosts. The tracer redacts every key that was loaded.
- Tests: a contract test that no `*_API_KEY` reaches `safeEnv`.
- *At the end:* npm users can bench OpenAI (gpt-6-luna with reasoning off), Qwen, GLM, MiniMax, Groq, Together, Fireworks, OpenRouter (pinned) and local models, each with its own key, from a JSON file.

**P2: native Anthropic adapter (~2 days)**
- New `src/providers/anthropic.ts`: convert messages both ways, set top-level `cache_control:{type:'ephemeral'}`, round-trip thinking blocks, and map usage (prompt = input + cache_read + cache_creation; cacheWrite = cache_creation_input_tokens). Tool input comes back as JSON, so set `structuredToolArgs: true`.
- Use `@anthropic-ai/sdk` as an esbuild external, as is done for `openai`, or plain fetch.
- *At the end:* Claude Haiku 5.5 and Sonnet 5.6 bench with caching and visible thinking tokens, so $/task is fair.

**P3: UX, report, export, tests (~2 days)**
- `src/cli.ts`: `harnesslab models [--provider x] [--refresh]` lists presets, whether each key is set, and each price and its source. `harnesslab check-model <provider/id>` costs under a cent (estimate). It checks the key, a tool call with parseable JSON, a second turn with the echo, the usage fields (flagging cache fields that are always zero) and rejected params, then prints a JSON snippet to paste into the model file.
- `--dry-run` shows each model's price source and warns about models that never passed `check-model`.
- `src/runner/bench.ts`: per-provider estimate profile (cache share, tokenizer multiplier, thinking multiplier).
- Report: add per-cell cache-hit rate, repair-attempt and repair-success rate, and a reasoning-mode label. Show `no-repair` as "n/a (structured tool input)" for native Anthropic.
- `src/export/aider.ts`: map provider to prefix (`deepseek/`, `openai/`, `anthropic/`, `openrouter/`, `dashscope/`). Generic endpoints get `openai/<id>` plus an `OPENAI_API_BASE` comment.
- Tests: contract tests, `tests/fixtures/providers/<provider>/`, and an opt-in `npm run smoke` that never runs in PR CI.
- *At the end:* a user can find, check and price a model before spending money, and export the winner to Aider.

**P4 (optional, ~1.5 days): OpenAI Responses adapter.** Only build it if a cheap OpenAI model with reasoning on and tools turns out to matter. Without it, every OpenAI row runs with reasoning off.

## 6. Cost to bench the first models

Method, all **estimates**: the measured v1-full profile (864 runs, 153.8M prompt tokens with 94.3% cache hits, 5.77M output tokens; deepseek-flash at peak reproduces $10.43 exactly) priced at today's list prices. Every model is assumed to use flash's token counts. That is the main source of error:
- Output is about 66% of flash's cost.
- Always-thinking models will produce more output.
- Claude 4.7+'s tokenizer produces about 30% more tokens for the same text [7].
- Step counts will differ per model.

Expect figures to move 2–3x either way.

| Model (route) | Thinking? | Full bench, with caching | Without caching |
|---|---|---|---|
| deepseek-flash (direct, peak) | off | $10.43 (about $5.22 off-peak) | $53.06 |
| gpt-6-luna (OpenAI direct) | off (forced) | ~$5.44 | ~$18.27 |
| claude-haiku-5-5 (native) | on by default | ~$5.44 | ~$18.27 |
| qwen3.8-flash (Alibaba intl) | on by default | ~$6.79–$8.38 (depends on the cached price) | ~$25.78 |
| glm-5.3-flash (Z.ai direct) | always | ~$8.55 | ~$25.95 |
| glm-5.3-flash (OpenRouter row) | always | ~$4.28 | ~$13 |
| gpt-5.4-mini | off | ~$43.45 | ~$141 |
| gemini-3.8-flash | always | ~$39 through 2026, **~$78 from 2027-01-01** | ~$137 (2026 price) |
| claude-sonnet-5.6, full + baseline only (288 runs) | on by default | ~$31 | — |
| claude-sonnet-5.6, full bench | on by default | ~$94 | ~$365 |

**Suggested first set (4 new models + the reference):**
1. **gpt-6-luna**: OpenAI's cheapest model, #4 on OpenRouter by weekly tokens (7.3T) [36]. Its rows run with reasoning off.
2. **claude-haiku-5-5**: it is why the native adapter gets built properly.
3. **qwen3.8-flash**: answers the Qwen question and tests Alibaba's implicit cache.
4. **glm-5.3-flash** (Z.ai direct): #5 on OpenRouter (6.6T) [36], a popular open-weight cheap model.
5. Keep **deepseek-flash** as the baseline. DeepSeek variants hold OpenRouter's top three spots, about 149T tokens a week combined [36].

Together that is about $26–$30 (estimate) for four full benches. First run a **mandatory 1-trial pilot** per model (48 runs, about 1/18 of a full bench) to calibrate cost and catch compatibility problems. Optionally add a **claude-sonnet-5.6 reference row** on full + baseline (~$31) as a ceiling.

[36] https://openrouter.ai/rankings

## 7. Risks and mitigations

| Risk | Mitigation |
|---|---|
| **Unfair cost comparisons from caching.** Without caching, a bench costs 3–5x more (estimate). The Anthropic compat layer has no caching. | Native Anthropic adapter. Report the cache-hit rate per cell so readers can see when a gap comes from caching, not the harness. |
| **Mixed reasoning modes.** gpt-6-luna on Chat Completions runs with reasoning off, while Claude 5+, Gemini 3+, GLM-5.3 and Kimi K3 think always or by default. | Label the reasoning mode on every row and in the manifest. Say plainly that there is no like-for-like "cheap OpenAI with reasoning" row without P4. |
| **Wrong prices from OpenRouter data.** The catalog row shows the cheapest third-party endpoint: $0.02 input for DeepSeek flash vs $0.30 first-party. Ignoring `pricing.overrides` under-prices DeepSeek at peak by 2x. | Price from the serving provider's endpoint and parse both time-window and `min_prompt_tokens` overrides. Record the price source. Refuse to run with an unknown price, since $0 would defeat `--max-usd`. |
| **Non-comparable runs on OpenRouter.** There are 69 endpoints with different quantizations, and routing is random, weighted by share. | Require a provider pin with `allow_fallbacks:false`. Record the serving provider where possible (router metadata is experimental). |
| **Prices go stale.** Gemini 3.6/3.8 Flash double on 2027-01-01. Prices change without notice. | Date-stamp prices in every report. Let users override them. Use a 24h catalog cache with `--refresh`. |
| **Ceiling effect.** Flash already scores 93% [88–97] on `full`, and 48 tasks × 3 trials only detects gaps of roughly 5 pp or more (estimate). | Aim at cheap models. Give strong models a reduced reference row. Add a harder task tier before adding expensive models. |
| **`no-repair` looks meaningless on structured-args adapters.** | Adapters declare `structuredToolArgs`, and the report shows "n/a". Show repair rates per model; which models need repair is itself a result. |
| **Key leakage to the wrong host.** | One env var per provider. `HARNESSLAB_API_KEY` is only sent to DeepSeek. Warn when a vendor key goes to a non-preset host. Redact all loaded keys. Keep `safeEnv` key-free. |
| **Upkeep and scope creep.** | Support only OpenAI-compatible endpoints, OpenRouter and native Anthropic. Handle each quirk with a flag, not new code. Don't become Inspect AI or Harbor; compete on the per-model harness analysis. |
| **Undocumented compat behaviour** (Gemini thought signatures, MiniMax's reasoning field, Qwen thinking with tools, the llama.cpp Qwen3 parser bug). | `check-model` plus recorded fixtures. Don't list a provider as supported until a smoke run passes. |

## 8. Open questions for the author

1. **Does the deployed site still say "one config line"?** The checkout and README are already accurate.
2. **Reasoning policy for OpenAI.** Is "gpt-6-luna with reasoning off" a fair row, or do you want P4 (Responses API) in v1.2 so cheap OpenAI models can be benched with reasoning on?
3. **Claude through the compat layer: allow it with a warning, or block it** until the native adapter ships?
4. **OpenRouter without a pin: refuse, or warn and record?**
5. **Cost source.** Estimate from list prices for every provider, or prefer provider-reported cost (OpenRouter `usage.cost`) where it exists and show the drift?
6. **Harder tasks first?** If Sonnet-class reference rows are wanted, is the 48-task suite hard enough, or does a harder tier come before expensive models?
7. **Temperature policy.** Default to never sending temperature, and put it in the cell key when set?
8. **Mandatory pilot.** Should `bench` refuse a model that has never passed `check-model`, or a 1-trial pilot, unless `--skip-check` is given?

**Could not verify:**
- Kimi K3 prices (official tables render empty) and Kimi's international base URL.
- Groq, xAI and Fireworks prices beyond the docs cited (not re-checked by the fact-check).
- Whether automatic caching on OpenAI charges the listed cache-write prices.
- Qwen3.8-flash's exact first-party cached price.
- The swebench.com bash-only page (404 today) and the Artificial Analysis harness comparison.
- The 69.7% to 77.0% figure attributed to arXiv 2605.23950.
