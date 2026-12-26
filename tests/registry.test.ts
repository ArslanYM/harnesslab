import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MODELS } from '../harnesslab.config.ts';
import { MODELS_FILE, loadModelsFile, resolveModel, validateEntries } from '../src/providers/registry.ts';

const price = { inputHit: 0.1, inputMiss: 1, output: 2 };

describe('resolveModel', () => {
  it('everything after the first "/" is the provider\'s own id', () => {
    expect(resolveModel('openrouter/z-ai/glm-5.3-flash')).toMatchObject({
      label: 'openrouter/z-ai/glm-5.3-flash', provider: 'openrouter', id: 'z-ai/glm-5.3-flash', baseURL: 'https://openrouter.ai/api/v1',
    });
  });

  it('the old labels are unchanged aliases', () => {
    for (const m of MODELS) {
      const { label, id, baseURL, extraBody, price: p } = m;
      expect(resolveModel(m.label)).toMatchObject({ label, id, baseURL, provider: 'deepseek', price: p, ...(extraBody && { extraBody }) });
    }
    expect(resolveModel('deepseek-flash').extraBody).toEqual({ thinking: { type: 'disabled' } });
    expect(resolveModel('deepseek-flash').quirks?.temperature).toBe('send');
  });

  it('known models come with the settings they need', () => {
    expect(resolveModel('openai/gpt-6-luna').extraBody).toEqual({ reasoning_effort: 'none' });
  });

  it('an unknown name lists what would work', () => {
    expect(() => resolveModel('gpt-6-luna')).toThrow(/deepseek-flash.*<provider>\/<model-id>.*openai/);
    expect(() => resolveModel('nope/x')).toThrow(/unknown model/);
    expect(() => resolveModel('constructor/x')).toThrow(/unknown model/);
    expect(() => resolveModel('openai/bad name')).toThrow(/bad model name/);
  });

  it('an entry overrides a built-in model, keeping the settings it does not mention', () => {
    const entries = validateEntries([{ label: 'deepseek-flash', id: 'deepseek-flash', price, extraBody: { seed: 1 } }]);
    expect(resolveModel('deepseek-flash', entries)).toMatchObject({ price, priceSource: MODELS_FILE, extraBody: { thinking: { type: 'disabled' }, seed: 1 } });
  });

  it('an entry applies to its provider/id too, and two of them must be told apart', () => {
    const one = [{ label: 'luna', provider: 'openai', id: 'gpt-6-luna', price }];
    expect(resolveModel('openai/gpt-6-luna', validateEntries(one))).toMatchObject({ label: 'luna', price });
    const two = validateEntries([...one, { label: 'luna-2', provider: 'openai', id: 'gpt-6-luna' }]);
    expect(() => resolveModel('openai/gpt-6-luna', two)).toThrow(/luna, luna-2/);
  });

  it('label and provider are optional', () => {
    const entries = validateEntries([{ id: 'zai/glm-9' }, { id: 'my-model', baseURL: 'https://h.example/v1', apiKeyEnv: 'H_API_KEY' }, { provider: 'qwen', id: 'qwen-x' }]);
    expect(resolveModel('zai/glm-9', entries)).toMatchObject({ provider: 'zai', id: 'glm-9' });
    expect(resolveModel('my-model', entries)).toMatchObject({ provider: 'custom', baseURL: 'https://h.example/v1' });
    expect(resolveModel('qwen/qwen-x', entries)).toMatchObject({ provider: 'qwen', id: 'qwen-x' });
  });

  it('a list price does not follow a model to another address', () => {
    const at = (baseURL?: string) => resolveModel('m', validateEntries([{ label: 'm', provider: 'qwen', id: 'qwen3.8-flash', ...(baseURL && { baseURL }) }]));
    expect(at().price).toBeDefined();
    expect(at('https://dashscope.aliyuncs.com/compatible-mode/v1').price).toBeUndefined();
    const remoteOllama = resolveModel('o', validateEntries([{ label: 'o', provider: 'ollama', id: 'x', baseURL: 'https://gpu.example/v1' }]));
    expect(remoteOllama.price).toBeUndefined();
  });
});

describe('harnesslab.models.json validation', () => {
  const ok = { label: 'm', id: 'm', baseURL: 'https://h.example/v1', apiKeyEnv: 'H_API_KEY', price };
  const bad: Array<[string, object, RegExp]> = [
    ['a literal key', { apiKey: 'hunter2' }, /never put a key/],
    ['api_key', { api_key: 'hunter2' }, /never put a key/],
    ['a key where its variable name belongs', { apiKeyEnv: 'hunter2' }, /NAME of an env var/],
    ['a credential header', { headers: { Authorization: 'Bearer hunter2' } }, /looks like a credential/],
    ['a credential header, other spelling', { headers: { 'X-Auth': 'hunter2' } }, /looks like a credential/],
    ['a key in extraBody', { extraBody: { api_key: 'hunter2' } }, /must not carry a key/],
    ['a key in the URL', { baseURL: 'https://h.example/v1?key=hunter2' }, /key in its query/],
    ['a password in the URL', { baseURL: 'https://u:hunter2@h.example/v1' }, /user name or password/],
    ['anything key-shaped', { headers: { 'X-Note': 'sk-hunter2hunter2hunter2' } }, /looks like an API key/],
    ['plain http', { baseURL: 'http://h.example/v1' }, /https/],
    ['a localhost look-alike', { baseURL: 'http://localhost.h.example/v1' }, /https/],
    ['another scheme', { baseURL: 'file:///etc/passwd' }, /https/],
    ['an unknown provider', { provider: 'acme' }, /unknown provider/],
    ['an unknown field', { modle: 'x' }, /unknown field "modle"/],
    ['no id', { id: undefined }, /"id" is required/],
    ['a label with "|" or spaces', { label: 'a | b' }, /"label"/],
    ['a price as text', { price: { ...price, output: '2' } }, /price\.output/],
    ['a negative price', { price: { ...price, inputMiss: -1 } }, /price\.inputMiss/],
    ['half a price', { price: { inputMiss: 1, output: 2 } }, /price\.inputHit/],
    ['a tier without a threshold', { price: { ...price, tiers: [price] } }, /"above"/],
    ['an unknown quirk', { quirks: { temprature: 'omit' } }, /unknown quirk/],
    ['a bad quirk value', { quirks: { temperature: 0 } }, /bad value for quirk/],
  ];
  it.each(bad)('rejects %s, without repeating the value', (_name, change, message) => {
    const run = () => validateEntries([ok, { ...ok, label: 'n', ...change }]);
    expect(run).toThrow(message);
    expect(run).toThrow(/entry 2/);
    try { run(); } catch (e) { expect((e as Error).message).not.toContain('hunter2'); }
  });

  it('rejects duplicates, a custom model without an address, and anything but a list', () => {
    expect(() => validateEntries([ok, ok])).toThrow(/duplicate label/);
    expect(() => validateEntries([{ provider: 'custom', id: 'x' }])).toThrow(/baseURL/);
    expect(() => validateEntries([{ id: 'x' }])).toThrow(/"provider".*"baseURL"/);
    expect(() => validateEntries({ models: [] })).toThrow(/expected a list/);
  });

  it('accepts a full entry, and http on this machine', () => {
    const full = { ...ok, price: { ...price, cacheWrite: 1.25, tiers: [{ above: 1000, ...price }] }, headers: { 'X-Title': 'lab', 'X-Author': 'me' }, extraBody: { seed: 1 }, quirks: { temperature: 'omit', maxTokens: 9, maxTokensParam: 'max_completion_tokens', reasoning: 'strip', thinking: false } };
    expect(validateEntries([full, { id: 'l', baseURL: 'http://localhost:8080/v1' }, { id: '@cf/meta/x', label: 'cf', baseURL: 'https://cf.example/v1' }])).toHaveLength(3);
  });

  it('is read from the working folder; broken JSON is not quoted back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-models-'));
    expect(loadModelsFile(dir)).toEqual([]);
    writeFileSync(join(dir, MODELS_FILE), JSON.stringify([ok]));
    expect(loadModelsFile(dir)).toEqual([ok]);
    writeFileSync(join(dir, MODELS_FILE), '[{"apiKey": "hunter2",]');
    expect(() => loadModelsFile(dir)).toThrow(/^harnesslab\.models\.json: not valid JSON$/);
  });
});
