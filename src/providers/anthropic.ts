// The native Anthropic Messages API, over plain fetch. The rest of harnesslab speaks OpenAI chat format, so this
// converts both ways. The reply's own content blocks travel with the assistant message and are sent back exactly
// as received: thinking blocks are signed, and are rejected if anything before or inside them changes.
import type { ModelClient, ModelResponse, ModelSpec, Msg, ToolDef, Usage } from '../types.ts';
import { withRetry, type RetryOptions } from './retry.ts';

export const ANTHROPIC_VERSION = '2026-10-21';
/** max_tokens is required. Enough for a whole-file edit plus thinking, and still safe without streaming. */
export const DEFAULT_MAX_TOKENS = 16_000;
const TIMEOUT_MS = 300_000; // Node's fetch gives up waiting for headers then anyway

type Block = Record<string, unknown> & { type: string };
export interface AnthropicMessage { role: 'user' | 'assistant'; content: Block[] }

const textIn = (content: unknown): string => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map((c: any) => c?.text ?? '').join('') : '';

const jsonObject = (s: string): Record<string, unknown> => {
  try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
};

/**
 * Chat history → system prompt + alternating turns. It is a pure function of the history and only ever appends,
 * so each request starts with the previous one byte for byte (what caching and thinking blocks need).
 */
export function toAnthropic(messages: Msg[]): { system?: string; messages: AnthropicMessage[] } {
  const system: string[] = [];
  const out: AnthropicMessage[] = [];
  // Tool results and any note that follows them share one user turn, results first.
  const user = (block: Block) => {
    const last = out.at(-1);
    if (last?.role === 'user') last.content.push(block);
    else out.push({ role: 'user', content: [block] });
  };
  for (const m of messages as any[]) {
    if (m.role === 'system' || m.role === 'developer') system.push(textIn(m.content));
    else if (m.role === 'tool') user({ type: 'tool_result', tool_use_id: m.tool_call_id, ...(textIn(m.content) && { content: textIn(m.content) }) });
    else if (m.role === 'user') { if (textIn(m.content)) user({ type: 'text', text: textIn(m.content) }); }
    else if (m.role === 'assistant') {
      const content: Block[] = m.anthropic_content ?? [
        ...(textIn(m.content) ? [{ type: 'text', text: textIn(m.content) }] : []),
        ...(m.tool_calls ?? []).map((c: any) => ({ type: 'tool_use', id: c.id, name: c.function.name, input: jsonObject(c.function.arguments) })),
      ];
      if (content.length) out.push({ role: 'assistant', content });
    }
  }
  return { ...(system.length && { system: system.join('\n\n') }), messages: out };
}

export function toAnthropicTools(tools: ToolDef[]): Array<Record<string, unknown>> {
  return tools.map((t: any) => ({
    name: t.function.name,
    ...(t.function.description && { description: t.function.description }),
    input_schema: t.function.parameters ?? { type: 'object', properties: {} },
  }));
}

/** input_tokens is only the uncached remainder: the prompt is that plus what was read from and written to the cache. */
export function anthropicUsage(u: any): Usage {
  const read = u?.cache_read_input_tokens ?? 0, written = u?.cache_creation_input_tokens ?? 0;
  return {
    promptTokens: (u?.input_tokens ?? 0) + read + written,
    cachedPromptTokens: read,
    completionTokens: u?.output_tokens ?? 0, // includes thinking
    ...(written && { cacheWriteTokens: written }),
  };
}

/** A response → the shape the loop knows, keeping the raw blocks for the echo. */
export function fromAnthropic(res: any): Omit<ModelResponse, 'latencyMs'> {
  const blocks: Block[] = res.content ?? [];
  const of = (type: string) => blocks.filter(b => b.type === type);
  const text = of('text').map(b => b.text).join('') || null;
  // Only a `tool_use` stop has complete calls: a reply cut off by max_tokens may hold half an input.
  const toolCalls = res.stop_reason === 'tool_use'
    ? of('tool_use').map(b => ({ id: String(b.id), name: String(b.name), argsJson: JSON.stringify(b.input ?? {}) }))
    : [];
  const thinking = of('thinking').map(b => b.thinking).join('');
  const assistantMessage = {
    role: 'assistant', content: text,
    ...(toolCalls.length && { tool_calls: toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.argsJson } })) }),
    anthropic_content: blocks,
  };
  return { content: text, toolCalls, reasoningContent: thinking || undefined, assistantMessage: assistantMessage as unknown as Msg, usage: anthropicUsage(res.usage) };
}

export function createAnthropicClient(spec: ModelSpec, apiKey: string, opts: RetryOptions = {}): ModelClient {
  const url = `${spec.baseURL.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/messages`;
  return {
    async chat({ messages, tools }): Promise<ModelResponse> {
      // No temperature: this API version rejects it. No refusal fallbacks: another model's answer would be scored.
      const body = JSON.stringify({
        model: spec.id,
        max_tokens: spec.quirks?.maxTokens ?? DEFAULT_MAX_TOKENS,
        ...toAnthropic(messages),
        ...(tools.length && { tools: toAnthropicTools(tools) }),
        cache_control: { type: 'ephemeral' }, // cache up to the last block; each step reads the step before
        ...spec.extraBody,
      });
      return withRetry(async () => {
        const started = Date.now();
        let res: Response, raw: string;
        try {
          res = await fetch(url, {
            method: 'POST', body,
            headers: { 'content-type': 'application/json', 'anthropic-version': ANTHROPIC_VERSION, ...spec.headers, 'x-api-key': apiKey },
            redirect: 'error', // fetch would carry x-api-key along to wherever it was sent
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          raw = await res.text();
        } catch (e) {
          // fetch reports network trouble as a TypeError, which the retry policy would take for a bug of ours.
          throw new Error(`could not reach ${new URL(url).host}: ${(e as any).cause?.message ?? (e as Error).message}`);
        }
        let json: any;
        try { json = JSON.parse(raw); } catch { json = undefined; }
        if (!res.ok || !json) {
          const message = json?.error?.message ?? (res.ok ? 'the response is not JSON' : raw.slice(0, 200));
          throw Object.assign(new Error(`${res.status} ${message}`), { status: res.ok ? 502 : res.status, headers: res.headers });
        }
        return { ...fromAnthropic(json), latencyMs: Date.now() - started };
      }, opts);
    },
  };
}
