import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tracer, readTrace, redactSecrets } from '../src/trace/tracer.ts';

const tmpFile = () => join(mkdtempSync(join(tmpdir(), 'hl-trace-')), 'nested', 't.jsonl');

describe('redactSecrets', () => {
  it('redacts the literal secret and sk- patterns', () => {
    const out = redactSecrets('key=MYSECRET123 other=sk-abcdefghijklmnopqrstu end', ['MYSECRET123']);
    expect(out).toBe('key=[REDACTED] other=[REDACTED] end');
  });
  it('knows other vendors\' key shapes, and leaves ordinary words alone', () => {
    for (const k of ['sk-ant-api03-abc_DEF-0123456789', 'sk-or-v1-0123456789abcdef0123', 'sk-proj-abc_DEF-0123456789', 'gsk_0123456789abcdefghijABCDEF', `AIza${'x'.repeat(35)}`]) {
      expect(redactSecrets(`key ${k}.`, [])).toBe('key [REDACTED].');
    }
    expect(redactSecrets('task-or-something-longer-than-that', [])).toBe('task-or-something-longer-than-that');
  });
  it('ignores empty secrets', () => {
    expect(redactSecrets('hello', [''])).toBe('hello');
  });
});

describe('Tracer', () => {
  it('redacts secrets inside nested data', () => {
    const f = tmpFile();
    const t = new Tracer(f, ['TOPSECRET']);
    t.event('model_call', { messages: [{ content: 'use TOPSECRET and sk-zzzzzzzzzzzzzzzzzzzz' }] });
    const raw = readFileSync(f, 'utf8');
    expect(raw).not.toContain('TOPSECRET');
    expect(raw).not.toContain('sk-zzzz');
    expect(raw).toContain('[REDACTED]');
  });
  it('writes valid JSONL, one line per event, with t and type', () => {
    const f = tmpFile();
    const t = new Tracer(f, []);
    t.event('run_start', { a: 1 });
    t.event('run_end', { b: 2 });
    const lines = readFileSync(f, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]!);
    expect(first.type).toBe('run_start');
    expect(first.a).toBe(1);
    expect(typeof first.t).toBe('string');
  });
  it('readTrace round-trips', () => {
    const f = tmpFile();
    const t = new Tracer(f, []);
    t.event('tool_call', { name: 'bash' });
    expect(readTrace(f)).toEqual([expect.objectContaining({ type: 'tool_call', name: 'bash' })]);
    expect(t.file).toBe(f);
  });
});

describe('Tracer live callback', () => {
  it('calls onEvent with each (redacted) event', () => {
    const seen: any[] = [];
    const t = new Tracer(tmpFile(), ['S3CRET'], e => seen.push(e));
    t.event('tool_call', { name: 'bash', args: 'echo S3CRET' });
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe('tool_call');
    expect(seen[0].args).toBe('echo [REDACTED]');
  });
});
