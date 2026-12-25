// A scripted stand-in for a real model: no network, no cost, fully predictable.
import type { ModelClient, ModelResponse, Msg } from '../../src/types.ts';

export interface ScriptStep {
  content?: string;
  /** args may be an object (serialised for you) or a raw string (to simulate broken JSON). */
  toolCalls?: Array<{ name: string; args: object | string }>;
  reasoningContent?: string;
  /** Simulate an API failure on this call. */
  throws?: boolean;
}

export function fakeModel(script: ScriptStep[]): ModelClient & { requests: Msg[][] } {
  const requests: Msg[][] = [];
  let i = 0;
  return {
    requests,
    async chat({ messages }): Promise<ModelResponse> {
      requests.push(structuredClone(messages));
      const step = script[i] ?? { content: 'I am done.' };
      const callIndex = i++;
      if (step.throws) throw Object.assign(new Error('fake API failure'), { status: 400 });
      const toolCalls = (step.toolCalls ?? []).map((c, j) => ({
        id: `call_${callIndex}_${j}`,
        name: c.name,
        argsJson: typeof c.args === 'string' ? c.args : JSON.stringify(c.args),
      }));
      const assistantMessage: any = { role: 'assistant', content: step.content ?? '' };
      if (toolCalls.length) assistantMessage.tool_calls = toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.argsJson } }));
      if (step.reasoningContent) assistantMessage.reasoning_content = step.reasoningContent;
      return {
        content: step.content ?? null,
        toolCalls,
        reasoningContent: step.reasoningContent,
        assistantMessage,
        usage: { promptTokens: 100, cachedPromptTokens: 0, completionTokens: 10 },
        latencyMs: 1,
      };
    },
  };
}
