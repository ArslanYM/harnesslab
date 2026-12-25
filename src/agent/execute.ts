// Runs ONE tool call the model asked for. Nothing in here may crash the agent:
// every failure becomes an error result the model can read and react to.
import type { Hooks, Tool, ToolCall, ToolContext, ToolResult } from '../types.ts';
import type { Tracer } from '../trace/tracer.ts';
import { capOutput } from './tools/index.ts';

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function tryParse(s: string): Record<string, unknown> | undefined {
  try { const v = JSON.parse(s); return isPlainObject(v) ? v : undefined; } catch { return undefined; }
}

/** Lenient repair for the usual cheap-model mistakes. Each fix is applied cumulatively. */
export function repairToolArgs(raw: string): { ok: true; value: Record<string, unknown> } | { ok: false } {
  let s = raw.trim();
  const attempts: Array<(x: string) => string> = [
    x => x.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''),           // code fences
    x => { const a = x.indexOf('{'), b = x.lastIndexOf('}'); return a >= 0 && b > a ? x.slice(a, b + 1) : x; }, // prose around JSON
    x => x.replace(/,\s*([}\]])/g, '$1'),                                          // trailing commas
    x => (x.includes('"') ? x : x.replace(/'/g, '"')),                             // single quotes (only if no double quotes)
  ];
  const first = tryParse(s);
  if (first) return { ok: true, value: first };
  for (const fix of attempts) {
    s = fix(s);
    const v = tryParse(s);
    if (v) return { ok: true, value: v };
  }
  return { ok: false };
}

/** Build a minimal valid example from a tool's JSON schema (required props only). */
function exampleFor(tool: Tool): string {
  const params = (tool.definition as any).function?.parameters ?? {};
  const props: Record<string, any> = params.properties ?? {};
  const ex: Record<string, unknown> = {};
  for (const key of params.required ?? []) {
    const type = props[key]?.type;
    ex[key] = type === 'integer' || type === 'number' ? 1 : type === 'array' ? ['...'] : type === 'boolean' ? true : '...';
  }
  return JSON.stringify(ex);
}

export async function executeToolCall(
  call: ToolCall, tools: Tool[], ctx: ToolContext, hooks: Hooks, tracer: Tracer, opts: { toolRepair: boolean },
): Promise<ToolResult> {
  tracer.event('tool_call', { id: call.id, name: call.name, args: call.argsJson });
  let repaired: boolean | undefined;
  const finish = (result: ToolResult): ToolResult => {
    const capped = { ...result, content: capOutput(result.content) };
    tracer.event('tool_result', { id: call.id, name: call.name, isError: capped.isError, content: capped.content, ...(repaired !== undefined && { repaired }) });
    return capped;
  };

  const tool = tools.find(t => t.name === call.name);
  if (!tool) return finish({ isError: true, content: `unknown tool '${call.name}'. Available tools: ${tools.map(t => t.name).join(', ')}` });

  const raw = call.argsJson.trim() === '' ? '{}' : call.argsJson;
  let args = tryParse(raw);
  if (!args) {
    if (!opts.toolRepair) {
      return finish({ isError: true, content: `invalid JSON arguments for tool '${call.name}'. Send a JSON object.` });
    }
    const fixed = repairToolArgs(raw);
    repaired = fixed.ok;
    if (!fixed.ok) {
      const schema = JSON.stringify((tool.definition as any).function?.parameters ?? {});
      return finish({ isError: true, content: `invalid JSON arguments for tool '${call.name}'. Send ONE JSON object matching this schema: ${schema}\nExample: ${exampleFor(tool)}` });
    }
    args = fixed.value;
  }

  const decision = hooks.beforeToolCall?.(call, ctx) ?? { kind: 'allow' as const };
  if (decision.kind === 'deny') return finish({ isError: true, content: `blocked by policy: ${decision.reason}` });

  let result: ToolResult;
  try {
    result = await tool.run(args, ctx);
  } catch (e) {
    result = { isError: true, content: `tool '${call.name}' crashed: ${(e as Error).message}` };
  }
  if (hooks.afterToolResult) result = hooks.afterToolResult(call, result, ctx);
  return finish(result);
}
