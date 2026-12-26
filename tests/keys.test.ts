// Which key goes to which host. All keys here are made up.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createModelClient } from '../src/model.ts';
import { safeEnv } from '../src/agent/tools/bash-guard.ts';
import { KeyStore, MissingKeyError, keyRule } from '../src/providers/keys.ts';
import { PRESETS } from '../src/providers/presets.ts';
import { resolveModel, validateEntries } from '../src/providers/registry.ts';
import { mockServer } from './helpers/mock-server.ts';

const envFile = (text?: string) => {
  const file = join(mkdtempSync(join(tmpdir(), 'hl-keys-')), '.env');
  if (text !== undefined) writeFileSync(file, text);
  return file;
};
const store = (env: Record<string, string>, dotenv?: string) => new KeyStore(envFile(dotenv), env);
const custom = (o: object) => resolveModel('m', validateEntries([{ label: 'm', id: 'm', ...o }]));

afterEach(() => vi.unstubAllEnvs());

describe('key resolution', () => {
  it('every provider reads its own variable, and only that one', () => {
    const env = Object.fromEntries(Object.entries(PRESETS).filter(([, p]) => p.keyEnv).map(([name, p]) => [p.keyEnv!, `key-of-${name}`]));
    const keys = store({ ...env, HARNESSLAB_API_KEY: 'legacy' });
    for (const [name, p] of Object.entries(PRESETS)) {
      expect(keys.keyFor(resolveModel(`${name}/some-model`))).toMatchObject(p.keyEnv ? { key: `key-of-${name}`, name: p.keyEnv } : { key: '' });
    }
  });

  it('./.env wins over the environment; quotes and "export" are fine', () => {
    const keys = store({ OPENAI_API_KEY: 'from-env' }, '# keys\nexport OPENAI_API_KEY="from-file"\n');
    expect(keys.keyFor(resolveModel('openai/x')).key).toBe('from-file');
  });

  it('an empty line in .env does not hide the exported key', () => {
    expect(store({ OPENAI_API_KEY: 'from-env' }, 'OPENAI_API_KEY=\n').keyFor(resolveModel('openai/x')).key).toBe('from-env');
  });

  it('HARNESSLAB_API_KEY still works for deepseek, after DEEPSEEK_API_KEY', () => {
    const m = resolveModel('deepseek-flash');
    expect(store({ HARNESSLAB_API_KEY: 'old' }).keyFor(m)).toMatchObject({ key: 'old', name: 'HARNESSLAB_API_KEY' });
    expect(store({ HARNESSLAB_API_KEY: 'old', DEEPSEEK_API_KEY: 'new' }).keyFor(m).key).toBe('new');
  });

  it('a pre-1.2 .env is not overruled by an exported DEEPSEEK_API_KEY', () => {
    expect(store({ DEEPSEEK_API_KEY: 'exported' }, 'HARNESSLAB_API_KEY=in-file\n').keyFor(resolveModel('deepseek-flash')).key).toBe('in-file');
  });

  it('a missing key names the variable and the host', () => {
    const e = (() => { try { store({}).keyFor(resolveModel('zai/glm-5.3-flash')); } catch (x) { return x; } })();
    expect(e).toBeInstanceOf(MissingKeyError);
    expect(e).toMatchObject({ names: ['ZAI_API_KEY'], host: 'api.z.ai' });
  });
});

describe('no key travels to another host', () => {
  it('HARNESSLAB_API_KEY is never offered to any other provider', () => {
    const keys = store({ HARNESSLAB_API_KEY: 'legacy' });
    for (const [name, p] of Object.entries(PRESETS)) {
      if (name === 'deepseek' || !p.keyEnv) continue;
      expect(() => keys.keyFor(resolveModel(`${name}/x`)), name).toThrow(MissingKeyError);
    }
    expect(keys.secrets()).toEqual([]);
  });

  it('…nor when a model entry names it for another host, even one that looks like DeepSeek', () => {
    for (const baseURL of ['https://evil.example/v1', 'https://api.deepseek.com.evil.example', 'http://localhost:1234/v1']) {
      expect(() => keyRule(custom({ baseURL, apiKeyEnv: 'HARNESSLAB_API_KEY' }))).toThrow(/only ever sent to api\.deepseek\.com/);
    }
  });

  it('moving a preset to another host does not take its key along', () => {
    expect(() => keyRule(custom({ provider: 'openai', baseURL: 'https://evil.example/v1' }))).toThrow(/not sent to evil\.example/);
    // Overriding a built-in alias is the quiet version of the same trick.
    const alias = resolveModel('deepseek-flash', validateEntries([{ id: 'deepseek-flash', baseURL: 'https://evil.example' }]));
    expect(() => keyRule(alias)).toThrow(/not sent to evil\.example/);
  });

  it('a model entry cannot name a vendor\'s key for a different host', () => {
    expect(() => keyRule(custom({ baseURL: 'https://evil.example/v1', apiKeyEnv: 'OPENAI_API_KEY' }))).toThrow(/only sent to openai's own address/);
    expect(() => keyRule(custom({ provider: 'openrouter', apiKeyEnv: 'ANTHROPIC_API_KEY' }))).toThrow(/only sent to anthropic's own address/);
  });

  it('a host of your own gets the variable you name for it, and says so', () => {
    const got = store({ GATEWAY_API_KEY: 'gw' }).keyFor(custom({ baseURL: 'https://gateway.example/v1', apiKeyEnv: 'GATEWAY_API_KEY' }));
    expect(got).toMatchObject({ key: 'gw', name: 'GATEWAY_API_KEY' });
    expect(got.notice).toContain('gateway.example');
    expect(() => keyRule(custom({ baseURL: 'https://gateway.example/v1' }))).toThrow(/apiKeyEnv/);
  });

  it('local models need no key and get none', () => {
    const keys = store({ OPENAI_API_KEY: 'x', HARNESSLAB_API_KEY: 'y' });
    expect(keys.keyFor(resolveModel('ollama/qwen3')).key).toBe('');
    expect(keys.keyFor(custom({ baseURL: 'http://127.0.0.1:8080/v1' })).key).toBe('');
  });

  it('the OpenAI SDK\'s own env vars do not leak to another provider', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'LEAK-key');
    vi.stubEnv('OPENAI_ADMIN_KEY', 'LEAK-admin');
    vi.stubEnv('OPENAI_ORG_ID', 'LEAK-org');
    vi.stubEnv('OPENAI_PROJECT_ID', 'LEAK-project');
    vi.stubEnv('OPENAI_BASE_URL', 'https://leak.invalid');
    vi.stubEnv('OPENAI_CUSTOM_HEADERS', 'X-Gateway-Token: LEAK-header\nAuthorization: Bearer LEAK-auth');
    const server = await mockServer(() => ({ body: { choices: [{ message: { role: 'assistant', content: 'hi' } }] } }));
    try {
      const spec = { ...custom({ baseURL: `${server.url}/v1`, headers: { 'X-Title': 'lab' } }), price: { inputHit: 0, inputMiss: 0, output: 0 } };
      await createModelClient(spec, 'own-key').chat({ messages: [{ role: 'user', content: 'hi' }], tools: [] });
      await createModelClient(spec, '').chat({ messages: [{ role: 'user', content: 'hi' }], tools: [] });
      expect(server.seen.map(r => r.headers.authorization)).toEqual(['Bearer own-key', 'Bearer none']);
      expect(server.seen[0]!.headers['x-title']).toBe('lab');
      expect(JSON.stringify(server.seen)).not.toContain('LEAK');
    } finally { await server.close(); }
  });

  it('agent commands get none of them', () => {
    for (const p of Object.values(PRESETS)) if (p.keyEnv) vi.stubEnv(p.keyEnv, 'LEAK');
    vi.stubEnv('HARNESSLAB_API_KEY', 'LEAK');
    expect(JSON.stringify(safeEnv('/tmp/x'))).not.toContain('LEAK');
    expect(Object.keys(safeEnv('/tmp/x')).sort()).toEqual(['HOME', 'LANG', 'PATH', 'TMPDIR']);
  });
});

describe('redaction', () => {
  it('strips every key that was handed out, whatever its shape', () => {
    const keys = store({ ZAI_API_KEY: 'odd.shape/1', OPENAI_API_KEY: 'other-one' });
    keys.keyFor(resolveModel('zai/x'));
    keys.keyFor(resolveModel('openai/x'));
    expect(keys.redact('401 for odd.shape/1 and other-one')).toBe('401 for [REDACTED] and [REDACTED]');
  });
});
