// bench.json: what a bench ran on, and when a resume must be refused.
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIGS, MODELS } from '../harnesslab.config.ts';
import { readMeta, runBench, type BenchOptions } from '../src/runner/bench.ts';
import { fromStored, recordedSpec } from '../src/runner/manifest.ts';
import { fileSafe, runIdFor, type RunOneOptions } from '../src/runner/run-one.ts';
import type { ModelSpec, RunRecord } from '../src/types.ts';

const spec: ModelSpec = {
  label: 'openrouter/z-ai/glm:x', provider: 'openrouter', id: 'z-ai/glm:x', baseURL: 'https://openrouter.ai/api/v1',
  extraBody: { provider: { order: ['z-ai'], allow_fallbacks: false } }, quirks: { temperature: 'omit' },
  price: { inputHit: 0.1, inputMiss: 1, output: 2 }, priceSource: 'harnesslab.models.json',
};
const task = { id: 'a', category: 'bug' as const, prompt: '', visibleTestCmd: '', hiddenTestCmd: '', dir: '' };

function bench(runsDir: string, model: ModelSpec, extra: Partial<BenchOptions> = {}) {
  const used: ModelSpec[] = [];
  const runOneFn = async (o: RunOneOptions): Promise<RunRecord> => {
    used.push(o.model);
    return { benchId: o.benchId, runId: 'r', taskId: o.task.id, model: o.model.label, config: o.config.name, trial: o.trial, passed: true, contaminated: false, stopReason: 'finish', steps: 1,
      usage: { promptTokens: 1, cachedPromptTokens: 0, completionTokens: 1 }, costUsd: 0.001, wallMs: 1, editsViaTool: 0, editsViaBash: 0 };
  };
  const done = runBench({ benchId: 'b', runsDir, tasks: [task], models: [model], configs: DEFAULT_CONFIGS.slice(0, 1), k: 1, concurrency: 1, maxUsd: 9, dryRun: false, apiKey: 'the-secret-key', tasksRoot: '/t', runOneFn, ...extra });
  return { done, used };
}
const dir = () => mkdtempSync(join(tmpdir(), 'hl-manifest-'));

describe('bench.json', () => {
  it('records each model with its price and source, never a key', async () => {
    const d = dir();
    await bench(d, { ...spec, apiKeyEnv: 'OPENROUTER_API_KEY' }).done;
    const meta = readMeta(join(d, 'b'))!;
    const { label, ...rest } = spec;
    expect(meta.specs).toEqual({ [label]: { ...rest, apiKeyEnv: 'OPENROUTER_API_KEY' } });
    expect(readFileSync(join(d, 'b', 'bench.json'), 'utf8')).not.toContain('the-secret-key');
    expect(fromStored(label, recordedSpec(meta.specs, label)!)).toMatchObject(spec);
  });

  it('refuses to resume once a model has changed, and says which part', async () => {
    const d = dir();
    await bench(d, spec).done;
    await expect(bench(d, { ...spec, extraBody: {} }).done).rejects.toThrow(/"openrouter\/z-ai\/glm:x" has changed .*extraBody/);
    await expect(bench(d, { ...spec, id: 'z-ai/glm-2', baseURL: 'https://x.example' }).done).rejects.toThrow(/id, baseURL/);
    await expect(bench(d, { ...spec, quirks: { ...spec.quirks, maxTokens: 5 } }).done).rejects.toThrow(/quirks/);
  });

  it('resumes when only the order of the fields differs, on the price it started with', async () => {
    const d = dir();
    await bench(d, spec).done;
    writeFileSync(join(d, 'b', 'results.jsonl'), '');
    const again = bench(d, { ...spec, extraBody: { provider: { allow_fallbacks: false, order: ['z-ai'] } }, price: { inputHit: 9, inputMiss: 9, output: 9 }, priceSource: 'today' });
    await again.done;
    expect(again.used[0]).toMatchObject({ price: spec.price, priceSource: spec.priceSource });
  });

  it('a bench.json from before 1.2 still resumes, and gains the spec', async () => {
    const d = dir();
    const m = MODELS[0]!;
    mkdirSync(join(d, 'b'), { recursive: true });
    writeFileSync(join(d, 'b', 'bench.json'), JSON.stringify({ benchId: 'b', k: 1, models: [m.label], configs: ['full'], tasks: ['a'] }));
    expect(await bench(d, m).done).toHaveLength(1);
    expect(readMeta(join(d, 'b'))!.specs![m.label]!.id).toBe('deepseek-flash');
  });

  it('each model gets its own key', async () => {
    const seen: Record<string, string> = {};
    const { done } = bench(dir(), spec, {
      models: [spec, MODELS[0]!], keyFor: m => `key-for-${m.provider}`,
      runOneFn: async o => { seen[o.model.label] = o.apiKey; throw new Error('enough'); },
    });
    await done;
    expect(seen).toEqual({ [spec.label]: 'key-for-openrouter', 'deepseek-flash': 'key-for-deepseek' });
  });
});

describe('labels in file names', () => {
  it('old labels are untouched; "/" never makes a folder', () => {
    expect(runIdFor('t', 'deepseek-flash', 'full', 0)).toBe('t__deepseek-flash__full__t0');
    expect(runIdFor('t', 'openrouter/z-ai/glm:x', 'full', 0)).toBe('t__openrouter+z-ai+glm=x__full__t0');
    expect(fileSafe('../../etc')).not.toMatch(/[/\\]/);
  });
  it('different labels stay different, and long ones fit in a file name', () => {
    const long = `openrouter/${'x'.repeat(120)}`;
    const labels = ['a/b', 'a:b', 'a-b', 'a@b', `${long}1`, `${long}2`];
    expect(new Set(labels.map(fileSafe)).size).toBe(labels.length);
    expect(fileSafe(long).length).toBeLessThanOrEqual(80);
  });
});
