import { describe, it, expect } from 'vitest';
import { checkModel } from '../src/providers/check.ts';
import { resolveModel } from '../src/providers/registry.ts';
import { fakeModel } from './helpers/fake-model.ts';

const m = resolveModel('groq/some-model');
const call = { toolCalls: [{ name: 'read_file', args: { path: 'package.json' } }], reasoningContent: 'hm' };

describe('checkModel', () => {
  it('passes a model that calls the tool and accepts its own reply back', async () => {
    const client = fakeModel([call, { content: 'demo' }]);
    const r = await checkModel(m, client, 'GROQ_API_KEY');
    expect(r.ok).toBe(true);
    expect(r.steps.map(s => s.name)).toEqual(['request', 'tool call', 'echo turn', 'usage']);
    expect(client.requests).toHaveLength(2);
    expect(client.requests[1]![2]).toMatchObject({ role: 'assistant', reasoning_content: 'hm' }); // echoed as received
  });

  const failing = (status: number, onTurn = 1) => {
    const fake = fakeModel([call]);
    let turn = 0;
    return { chat: async (req: any) => { if (++turn === onTurn) throw Object.assign(new Error(`HTTP ${status}`), { status }); return fake.chat(req); } };
  };
  it.each([[401, /GROQ_API_KEY/], [404, /unknown model/], [429, /limit/], [400, /reasoning_format/], [503, /try again/]])('a %i says what to do', async (status, fix) => {
    const r = await checkModel(m, failing(status), 'GROQ_API_KEY');
    expect(r).toMatchObject({ ok: false, steps: [{ name: 'request', ok: false }] });
    expect(r.steps[0]!.fix).toMatch(fix);
  });
  it('a refused echo points at the reasoning quirk', async () => {
    const r = await checkModel(m, failing(400, 2), 'GROQ_API_KEY');
    expect(r.steps.at(-1)).toMatchObject({ name: 'echo turn', ok: false, fix: expect.stringContaining('"reasoning": "echo"') });
  });
  it('no tool call, or arguments that are not JSON, fail', async () => {
    expect((await checkModel(m, fakeModel([{ content: 'I would read it' }]))).steps.at(-1)).toMatchObject({ name: 'tool call', ok: false });
    expect((await checkModel(m, fakeModel([{ toolCalls: [{ name: 'read_file', args: '{path:' }] }]))).steps.at(-1)!.detail).toContain('not a JSON object');
  });
  it('missing token counts fail: cost would read as $0', async () => {
    const fake = fakeModel([call, { content: 'demo' }]);
    const r = await checkModel(m, { chat: async req => ({ ...await fake.chat(req), usage: { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 } }) });
    expect(r.steps.at(-1)).toMatchObject({ name: 'usage', ok: false });
  });
});
