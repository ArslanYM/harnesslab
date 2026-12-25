// Talks to any OpenAI-compatible chat-completions endpoint (DeepSeek by default).
// The ONLY job here is transport: send messages + tools, return a normalised response, retry transient failures.
import OpenAI from 'openai';
import type { ModelClient, ModelResponse, ModelSpec, Msg, Price, ToolDef, Usage } from './types.ts';

/** The tiny slice of the OpenAI client we use — lets tests inject a fake. */
interface ChatCreator { chat: { completions: { create(body: any): Promise<any> } } }

export interface ModelClientOptions {
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  client?: ChatCreator;
}

/** DeepSeek reports cache hits/misses directly; OpenAI nests cached tokens. Accept both. */
export function normalizeUsage(u: any): Usage {
  if (!u) return { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 };
  const completionTokens = u.completion_tokens ?? 0;
  if (typeof u.prompt_cache_hit_tokens === 'number' || typeof u.prompt_cache_miss_tokens === 'number') {
    const hit = u.prompt_cache_hit_tokens ?? 0;
    const miss = u.prompt_cache_miss_tokens ?? 0;
    return { promptTokens: hit + miss, cachedPromptTokens: hit, completionTokens };
  }
  return {
    promptTokens: u.prompt_tokens ?? 0,
    cachedPromptTokens: u.prompt_tokens_details?.cached_tokens ?? 0,
    completionTokens,
  };
}

/** USD for one call (or a summed Usage). Prices are per 1M tokens. */
export function costOf(usage: Usage, price: Price): number {
  const miss = usage.promptTokens - usage.cachedPromptTokens;
  return (usage.cachedPromptTokens * price.inputHit + miss * price.inputMiss + usage.completionTokens * price.output) / 1_000_000;
}

function isRetryable(err: any): boolean {
  const status = err?.status;
  if (typeof status === 'number') return status === 408 || status === 409 || status === 429 || status >= 500;
  // No HTTP status: a network error, timeout or reset is worth retrying; a bug in our code is not.
  return !(err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError || err instanceof RangeError);
}

/** Seconds from a Retry-After header (plain object or Headers), if the server sent one. */
function retryAfterMs(err: any): number | undefined {
  const h = err?.headers;
  const raw = typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after'];
  const secs = Number(raw);
  return raw != null && Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 120) * 1000 : undefined;
}

/** Exponential backoff with jitter, capped at 30s; the server's Retry-After wins when it asks for longer. */
function backoffMs(attempt: number, err: unknown): number {
  const exp = Math.min(30_000, 500 * 2 ** attempt);
  const jittered = exp + Math.floor(Math.random() * exp * 0.25);
  return Math.max(jittered, retryAfterMs(err) ?? 0);
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export function createModelClient(spec: ModelSpec, apiKey: string, opts: ModelClientOptions = {}): ModelClient {
  // maxRetries: 0 on the SDK so OUR retry policy is the only one (and is testable).
  const client: ChatCreator = opts.client ?? new OpenAI({ apiKey, baseURL: spec.baseURL, maxRetries: 0 });
  const maxRetries = opts.maxRetries ?? 7; // ≈ 1 min of backoff before a run gives up
  const sleep = opts.sleep ?? defaultSleep;

  return {
    async chat({ messages, tools, temperature }: { messages: Msg[]; tools: ToolDef[]; temperature?: number }): Promise<ModelResponse> {
      const body: Record<string, unknown> = { model: spec.id, messages, ...spec.extraBody };
      if (tools.length) body.tools = tools;
      const t = temperature ?? spec.temperature;
      if (t !== undefined) body.temperature = t;

      for (let attempt = 0; ; attempt++) {
        const started = Date.now();
        try {
          const res = await client.chat.completions.create(body);
          const m = res.choices?.[0]?.message ?? { role: 'assistant', content: null };
          return {
            content: m.content ?? null,
            toolCalls: (m.tool_calls ?? []).map((c: any) => ({ id: c.id, name: c.function?.name ?? '', argsJson: c.function?.arguments ?? '' })),
            reasoningContent: m.reasoning_content ?? undefined,
            assistantMessage: m as Msg,
            usage: normalizeUsage(res.usage),
            latencyMs: Date.now() - started,
          };
        } catch (err) {
          if (attempt >= maxRetries || !isRetryable(err)) throw err;
          await sleep(backoffMs(attempt, err));
        }
      }
    },
  };
}
