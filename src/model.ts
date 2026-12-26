// The OpenAI-compatible transport (DeepSeek and most providers). Anthropic has its own: src/providers/anthropic.ts.
// The ONLY job here is transport: send messages + tools, return a normalised response, retry transient failures.
import OpenAI from 'openai';
import type { ModelClient, ModelResponse, ModelSpec, Msg, ToolDef, Usage } from './types.ts';
import { PRESETS } from './providers/presets.ts';
import { withRetry, type RetryOptions } from './providers/retry.ts';

export { costOf } from './providers/pricing.ts';

/** The tiny slice of the OpenAI client we use — lets tests inject a fake. */
interface ChatCreator { chat: { completions: { create(body: any): Promise<any> } } }

export interface ModelClientOptions extends RetryOptions {
  client?: ChatCreator;
}

/** DeepSeek reports cache hits/misses directly; OpenAI nests cached tokens. Accept both. */
export function normalizeUsage(u: any): Usage {
  if (!u) return { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 };
  // Some providers (Gemini, xAI) bill reasoning tokens but leave them out of completion_tokens; the total has them.
  const completionTokens = Math.max(u.completion_tokens ?? 0, (u.total_tokens ?? 0) - (u.prompt_tokens ?? u.total_tokens ?? 0));
  const extra = {
    // OpenAI/OpenRouter say cache_write_tokens; Qwen's explicit cache says cache_creation_input_tokens.
    ...((u.prompt_tokens_details?.cache_write_tokens || u.prompt_tokens_details?.cache_creation_input_tokens) && {
      cacheWriteTokens: (u.prompt_tokens_details.cache_write_tokens || u.prompt_tokens_details.cache_creation_input_tokens) as number,
    }),
    // OpenRouter: what was charged. With your own provider key, `cost` is only its fee.
    ...(typeof u.cost === 'number' && { providerCostUsd: u.cost + (u.is_byok ? u.cost_details?.upstream_inference_cost ?? 0 : 0) }),
  };
  if (typeof u.prompt_cache_hit_tokens === 'number' || typeof u.prompt_cache_miss_tokens === 'number') {
    const hit = u.prompt_cache_hit_tokens ?? 0;
    const miss = u.prompt_cache_miss_tokens ?? 0;
    return { promptTokens: hit + miss, cachedPromptTokens: hit, completionTokens, ...extra };
  }
  return {
    promptTokens: u.prompt_tokens ?? 0,
    cachedPromptTokens: u.prompt_tokens_details?.cached_tokens ?? 0,
    completionTokens,
    ...extra,
  };
}

/** Plain text of a reply. Mistral sends a list of chunks when reasoning is on. */
function textOf(content: unknown, type: 'text' | 'thinking'): string | null {
  if (typeof content === 'string') return type === 'text' ? content : null;
  if (!Array.isArray(content)) return null;
  const parts = content.filter((c: any) => c?.type === type)
    .map((c: any) => (type === 'text' ? c.text : textOf(c.thinking, 'text') ?? c.thinking) ?? '');
  return parts.length ? parts.join('') : null;
}

/** Arguments are a JSON string, except on a few servers that send the object itself. */
const argsText = (a: unknown): string => (typeof a === 'string' ? a : a ? JSON.stringify(a) : '');

const REASONING_FIELDS = ['reasoning_content', 'reasoning', 'reasoning_details'];

/** The real SDK client. It reads OPENAI_* env vars by itself; none of them may follow us to another provider. */
function sdkClient(spec: ModelSpec, apiKey: string): ChatCreator {
  const atOpenAI = PRESETS.openai!.hosts.includes(new URL(spec.baseURL).hostname);
  // Headers from OPENAI_CUSTOM_HEADERS are switched off elsewhere (and Authorization is pinned to our key).
  const stray = atOpenAI ? [] : (process.env.OPENAI_CUSTOM_HEADERS ?? '').split('\n').map(l => l.split(':')[0]!.trim()).filter(Boolean);
  const defaultHeaders = {
    ...Object.fromEntries(stray.map(name => [name, name.toLowerCase() === 'authorization' ? `Bearer ${apiKey || 'none'}` : null])),
    ...spec.headers,
  };
  // maxRetries: 0 on the SDK so OUR retry policy is the only one (and is testable).
  return new OpenAI({
    apiKey: apiKey || 'none', // local servers want no key, but the SDK insists on a string
    baseURL: spec.baseURL, maxRetries: 0, defaultHeaders,
    ...(!atOpenAI && { organization: null, project: null, adminAPIKey: null }),
  });
}

export function createModelClient(spec: ModelSpec, apiKey: string, opts: ModelClientOptions = {}): ModelClient {
  const client: ChatCreator = opts.client ?? sdkClient(spec, apiKey);
  const quirks = spec.quirks ?? {};

  return {
    async chat({ messages, tools, temperature }: { messages: Msg[]; tools: ToolDef[]; temperature?: number }): Promise<ModelResponse> {
      const body: Record<string, unknown> = { model: spec.id, messages, ...spec.extraBody };
      if (tools.length) body.tools = tools;
      const t = temperature ?? spec.temperature;
      if (t !== undefined && quirks.temperature !== 'omit') body.temperature = t;
      if (quirks.maxTokens) body[quirks.maxTokensParam ?? 'max_tokens'] = quirks.maxTokens;

      return withRetry(async () => {
        const started = Date.now();
        const res = await client.chat.completions.create(body);
        const choice = res.choices?.[0], m = choice?.message;
        // OpenRouter can answer 200 with an error, at the top or on the choice: an outage, not the model giving up.
        const error = res.error ?? choice?.error;
        if (error || !m) throw Object.assign(new Error(error?.message ?? 'the response has no choices'), { status: typeof error?.code === 'number' ? error.code : 502 });
        const sendBack = { ...m };
        if (quirks.reasoning === 'strip') for (const f of REASONING_FIELDS) delete sendBack[f];
        return {
          content: textOf(m.content, 'text'),
          toolCalls: (m.tool_calls ?? []).map((c: any) => ({ id: c.id, name: c.function?.name ?? '', argsJson: argsText(c.function?.arguments) })),
          reasoningContent: m.reasoning_content ?? m.reasoning ?? textOf(m.content, 'thinking') ?? undefined,
          assistantMessage: sendBack as Msg,
          usage: normalizeUsage(res.usage),
          latencyMs: Date.now() - started,
        };
      }, opts);
    },
  };
}
