// `check-model`: the smallest conversation that proves a model can drive the agent. Two calls: ask for one tool
// call, then send its result back with the model's own message, exactly as the loop does.
import type { ModelClient, ModelResponse, Msg, ToolDef, Usage } from '../types.ts';
import type { ResolvedModel } from './registry.ts';

export interface CheckStep { name: string; ok: boolean; detail: string; fix?: string }
export interface CheckResult { steps: CheckStep[]; usages: Usage[]; ok: boolean }

/** Output cap for the check, so it stays well under a cent on a cheap model. */
export const CHECK_MAX_TOKENS = 2048;

const TOOL: ToolDef = {
  type: 'function',
  function: {
    name: 'read_file', description: 'Read one file of the project.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
};

/** What to try for a failed request, by HTTP status and provider. */
export function fixFor(err: unknown, m: ResolvedModel, keyName: string | undefined, turn: 1 | 2): string {
  const status = (err as { status?: number })?.status;
  if (status === 401 || status === 403) {
    return `the key was refused: check ${keyName ?? 'apiKeyEnv'} belongs to this endpoint (and region), and may use this model`;
  }
  if (status === 402) return 'the account has no credit';
  if (status === 404) return `unknown model or address: check the id "${m.id}" and baseURL ${m.baseURL}`;
  if (status === 429) return 'rate or spending limit reached: wait, or raise the limit with the provider';
  if (status === 400 || status === 422) {
    if (turn === 2) return `the echoed reply was refused: try "quirks": { "reasoning": "${m.quirks?.reasoning === 'strip' ? 'echo' : 'strip'}" } in harnesslab.models.json`;
    if (m.provider === 'openai') return 'OpenAI reasoning models need "extraBody": { "reasoning_effort": "none" } to call tools here';
    if (m.provider === 'groq') return 'Groq reasoning models need "extraBody": { "reasoning_format": "parsed" } to call tools';
    return 'the endpoint rejected a request field: adjust "quirks" or "extraBody" in harnesslab.models.json';
  }
  if (status && status >= 500) return 'the provider failed: try again later';
  return `could not reach ${m.baseURL}: check the address and your network`;
}

const parsedArgs = (json: string): Record<string, unknown> | undefined => {
  try { const v = JSON.parse(json); return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined; } catch { return undefined; }
};
const short = (s: string) => (s.length > 60 ? `${s.slice(0, 59)}…` : s);

export async function checkModel(m: ResolvedModel, client: ModelClient, keyName?: string): Promise<CheckResult> {
  const steps: CheckStep[] = [];
  const usages: Usage[] = [];
  const done = (): CheckResult => ({ steps, usages, ok: steps.every(s => s.ok) });
  const messages: Msg[] = [
    { role: 'system', content: 'You are a coding agent. Use the tools you are given.' },
    { role: 'user', content: 'Call read_file with the path "package.json". After you see the result, reply with the package name.' },
  ];

  let first: ModelResponse;
  try {
    first = await client.chat({ messages, tools: [TOOL] });
  } catch (e) {
    steps.push({ name: 'request', ok: false, detail: (e as Error).message, fix: fixFor(e, m, keyName, 1) });
    return done();
  }
  usages.push(first.usage);
  steps.push({ name: 'request', ok: true, detail: `answered in ${(first.latencyMs / 1000).toFixed(1)} s` });

  const call = first.toolCalls[0];
  const args = call && parsedArgs(call.argsJson);
  if (!call || call.name !== 'read_file' || !args) {
    steps.push({
      name: 'tool call', ok: false,
      detail: !call ? `no tool call; it replied "${short(first.content ?? '')}"` : !args ? `arguments are not a JSON object: ${short(call.argsJson)}` : `called "${call.name}"`,
      fix: 'the agent needs native tool calling: check the model supports it (local servers may need it enabled, e.g. llama.cpp --jinja)',
    });
    return done();
  }
  steps.push({ name: 'tool call', ok: true, detail: `${call.name} ${short(call.argsJson)}` });

  messages.push(first.assistantMessage);
  for (const c of first.toolCalls) messages.push({ role: 'tool', tool_call_id: c.id, content: '{ "name": "demo", "version": "1.0.0" }' });
  try {
    const second = await client.chat({ messages, tools: [TOOL] });
    usages.push(second.usage);
    steps.push({ name: 'echo turn', ok: true, detail: 'the reply and the tool result were accepted' });
  } catch (e) {
    steps.push({ name: 'echo turn', ok: false, detail: (e as Error).message, fix: fixFor(e, m, keyName, 2) });
    return done();
  }

  const counted = usages.every(u => u.promptTokens > 0 && u.completionTokens > 0);
  const sum = (f: (u: Usage) => number) => usages.reduce((s, u) => s + f(u), 0);
  steps.push(counted
    ? { name: 'usage', ok: true, detail: `${sum(u => u.promptTokens)} prompt (${sum(u => u.cachedPromptTokens)} cached) · ${sum(u => u.completionTokens)} output tokens` }
    : { name: 'usage', ok: false, detail: 'token counts are missing', fix: 'without usage, costs and the budget guard are wrong: use an endpoint that reports it' });
  return done();
}
