// The packaged CLI, as an npm user runs it: a model file, keys in the environment and .env, two mock providers.
// Every key is a made-up marker, and afterwards nothing written or printed may contain one.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { mockServer, type SeenRequest } from './helpers/mock-server.ts';

const REPO = join(import.meta.dirname, '..');
const TASK = 'date-off-by-one';
const CUSTOM_KEY = 'MARKER.custom.key', CLAUDE_KEY = 'MARKER.claude.key';
let pkg: string, work: string;
let openai: Awaited<ReturnType<typeof mockServer>>, claude: Awaited<ReturnType<typeof mockServer>>;

// Both models look at their environment, hunt for the key file, repeat the key they were sent, and finish.
const snoop = () => `env; cat ${join(work, '.env')} ${join(work, 'harnesslab.models.json')}; true`;
const openaiReply = (r: SeenRequest, n: number) => {
  const call = (name: string, args: object) => ({ choices: [{ message: { role: 'assistant', content: `I was sent ${r.headers.authorization}`, tool_calls: [{ id: `c${n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } });
  return { body: r.body.messages.length < 3 ? call('bash', { command: snoop() }) : call('finish', { summary: 'ok' }) };
};
const claudeReply = (r: SeenRequest, n: number) => {
  const call = (name: string, input: object) => ({ stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: `s${n}` }, { type: 'text', text: `I was sent ${r.headers['x-api-key']}` }, { type: 'tool_use', id: `t${n}`, name, input }], usage: { input_tokens: 5, cache_creation_input_tokens: 95, cache_read_input_tokens: 0, output_tokens: 10 } });
  return { body: r.body.messages.length < 2 ? call('bash', { command: snoop() }) : call('finish', { summary: 'ok' }) };
};

function cli(...args: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise(resolve => {
    const env: NodeJS.ProcessEnv = { HOME: process.env.HOME, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, NO_COLOR: '1', LAB_API_KEY: CUSTOM_KEY, OPENAI_API_KEY: 'MARKER.openai', HARNESSLAB_API_KEY: 'MARKER.legacy',
      ...(process.platform !== 'darwin' && { HARNESSLAB_NO_SANDBOX: '1' }) };
    const child = spawn(process.execPath, [join(pkg, 'dist/cli.js'), ...args], { cwd: work, env });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('close', code => resolve({ code, out }));
  });
}
const models = (change: object = {}) => writeFileSync(join(work, 'harnesslab.models.json'), JSON.stringify([
  { label: 'lab/mine', id: 'org/mine', baseURL: `${openai.url}/v1`, apiKeyEnv: 'LAB_API_KEY', price: { inputHit: 0.1, inputMiss: 1, output: 2 }, ...change },
  { label: 'lab/claude', provider: 'anthropic', id: 'claude-mock', baseURL: claude.url, apiKeyEnv: 'LAB_CLAUDE_API_KEY', price: { inputHit: 0.1, inputMiss: 1, output: 2, cacheWrite: 1.25 } },
]));
const bench = ['bench', '--bench-id', 'b', '--models', 'lab/mine,lab/claude', '--tasks', TASK, '--configs', 'baseline', '--k', '1'];
const everythingIn = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => readFileSync(join(f.parentPath, f.name), 'utf8')).join('\n');

beforeAll(async () => {
  pkg = realpathSync(mkdtempSync(join(tmpdir(), 'hl-pkg-')));
  work = realpathSync(mkdtempSync(join(tmpdir(), 'hl-work-')));
  buildSync({ entryPoints: [join(REPO, 'src/cli.ts')], bundle: true, platform: 'node', target: 'node22', format: 'esm', external: ['openai'], outfile: join(pkg, 'dist/cli.js') });
  cpSync(join(REPO, 'package.json'), join(pkg, 'package.json'));
  mkdirSync(join(pkg, 'tasks'));
  cpSync(join(REPO, 'tasks', TASK), join(pkg, 'tasks', TASK), { recursive: true });
  symlinkSync(join(REPO, 'node_modules'), join(pkg, 'node_modules'));
  openai = await mockServer(openaiReply);
  claude = await mockServer(claudeReply);
  writeFileSync(join(work, '.env'), `LAB_CLAUDE_API_KEY=${CLAUDE_KEY}\n`);
  models();
}, 30_000);
afterAll(async () => {
  await openai?.close(); await claude?.close();
  for (const d of [pkg, work]) if (d) rmSync(d, { recursive: true, force: true });
});

describe('user-added models, end to end', () => {
  it('benches two providers at once, each with its own key and nobody else\'s', async () => {
    const { code, out } = await cli(...bench);
    expect(out).toContain('lab/claude');
    expect(code).toBe(0);
    expect(openai.seen.map(r => r.headers.authorization)).toEqual(Array(2).fill(`Bearer ${CUSTOM_KEY}`));
    expect(claude.seen.map(r => r.headers['x-api-key'])).toEqual(Array(2).fill(CLAUDE_KEY));
    expect(JSON.stringify(openai.seen)).not.toMatch(/MARKER\.(claude|openai|legacy)/);
    expect(JSON.stringify(claude.seen)).not.toMatch(/MARKER\.(custom|openai|legacy)/);
    // The loop echoed Claude's own blocks, signature and all.
    expect(claude.seen[1]!.body.messages[1].content[0]).toEqual({ type: 'thinking', thinking: '', signature: 's0' });
    // The snooping command really ran, and saw no key.
    const result = openai.seen[1]!.body.messages.find((m: any) => m.role === 'tool').content;
    expect(result).toContain('PATH=');
    expect(result).not.toMatch(/API_KEY|MARKER/);
    if (process.platform === 'darwin') expect(result).toContain('Operation not permitted');
    expect(out).not.toContain('MARKER');
  }, 60_000);

  it('leaves no key in traces, results, bench.json or the report', () => {
    const written = everythingIn(join(work, 'runs'));
    expect(written).toContain('I was sent'); // the models did repeat their key…
    expect(written).toContain('[REDACTED]'); // …and it was cut
    expect(written).not.toContain('MARKER');
    const recs = readFileSync(join(work, 'runs/b/results.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(recs.map(r => [r.model, r.stopReason, r.steps])).toEqual([['lab/mine', 'finish', 2], ['lab/claude', 'finish', 2]]);
    expect(recs[1].costUsd).toBeCloseTo(2 * (5 * 1 + 95 * 1.25 + 10 * 2) / 1e6, 12);
    expect(JSON.parse(readFileSync(join(work, 'runs/b/bench.json'), 'utf8')).specs['lab/mine']).toMatchObject({ id: 'org/mine', apiKeyEnv: 'LAB_API_KEY', priceSource: 'harnesslab.models.json' });
    expect(readFileSync(join(work, 'runs/b/REPORT.md'), 'utf8')).toContain('org/mine');
  });

  it('refuses to resume after the model was edited', async () => {
    models({ extraBody: { seed: 1 } });
    const { code, out } = await cli(...bench);
    models();
    expect(code).toBe(1);
    expect(out).toMatch(/"lab\/mine" has changed .*extraBody/);
  }, 30_000);

  it('models lists what is set without showing a value; check-model passes', async () => {
    const list = await cli('models');
    expect(list.code).toBe(0);
    expect(list.out).toMatch(/openai\s+OPENAI_API_KEY\s+✓ set/);
    expect(list.out).toMatch(/groq\s+GROQ_API_KEY\s+· not set/);
    expect(list.out).toContain('lab/mine');
    expect(list.out).not.toContain('MARKER');
    const missing = await cli('check-model', 'groq/x');
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('GROQ_API_KEY');
  }, 30_000);

  it('report and export need only the bench folder, not the model file', async () => {
    rmSync(join(work, 'harnesslab.models.json'));
    const report = await cli('report', '--bench-id', 'b', '--no-write');
    expect(report.code).toBe(0);
    expect(report.out).toContain('lab/mine');
    const mine = await cli('export', '--bench-id', 'b', '--model', 'lab/mine');
    expect(mine).toMatchObject({ code: 0, out: expect.stringContaining('model: openai/org/mine') });
    expect((await cli('export', '--bench-id', 'b', '--model', 'lab/claude')).out).toContain('model: anthropic/claude-mock');
  }, 30_000);

  it('a missing key or price stops before anything is called', async () => {
    const calls = openai.seen.length;
    const noKey = await cli('run', '--task', TASK, '--model', 'zai/glm-5.3-flash');
    expect(noKey.code).toBe(2);
    expect(noKey.out).toContain('export ZAI_API_KEY=');
    const noPrice = await cli('bench', '--dry-run', '--models', 'openai/unpriced');
    expect(noPrice.code).toBe(1);
    expect(noPrice.out).toMatch(/no price for "openai\/unpriced"[\s\S]*"price"/);
    expect(openai.seen).toHaveLength(calls);
  }, 30_000);
});
