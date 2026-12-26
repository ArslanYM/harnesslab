import { describe, it, expect } from 'vitest';
import { toAiderYaml } from '../src/export/aider.ts';
import { findConfig, findModel } from '../harnesslab.config.ts';
import type { ReportRow } from '../src/types.ts';

const row = {
  model: 'deepseek-flash', config: 'full', n: 6, tasks: 2,
  pass1: { mean: 0.5, lo: 0.25, hi: 0.75 }, usdPerTask: 0.0042,
} as ReportRow;

describe('toAiderYaml', () => {
  it('maps search-replace + test feedback to diff + auto-test', () => {
    const y = toAiderYaml({ model: findModel('deepseek-flash'), config: findConfig('full'), row, testCmd: 'npm test' });
    expect(y).toContain('model: deepseek/deepseek-flash');
    expect(y).toContain('edit-format: diff');
    expect(y).toContain('auto-test: true');
    expect(y).toContain('test-cmd: "npm test"');
    expect(y).toContain('pass@1 50% [25%–75%]');
  });
  it('maps whole-edit to edit-format whole', () => {
    const y = toAiderYaml({ model: findModel('deepseek-flash'), config: findConfig('whole-edit'), row, testCmd: 'npm test' });
    expect(y).toContain('edit-format: whole');
  });
  it('turns test feedback off and lists unmappable switches as comments', () => {
    const y = toAiderYaml({ model: findModel('deepseek-flash'), config: findConfig('no-feedback'), row, testCmd: 'npm test' });
    expect(y).toContain('auto-test: false');
    expect(y).not.toContain('test-cmd');
    expect(y).toMatch(/^#\s+- todo/m);
    expect(y.split('\n').filter(l => l && !l.startsWith('#')).every(l => /^[a-z-]+: /.test(l))).toBe(true);
  });
  it('notes thinking mode, which Aider config cannot express directly', () => {
    const y = toAiderYaml({ model: findModel('deepseek-flash-think'), config: findConfig('full'), row, testCmd: 'npm test' });
    expect(y).toMatch(/^#\s+- thinking mode ON/m);
  });
  it('keeps every line within 80 columns (long notes wrap as comments)', () => {
    const y = toAiderYaml({ model: findModel('deepseek-flash-think'), config: findConfig('full'), row, testCmd: 'npm test' });
    for (const l of y.split('\n')) expect([...l].length).toBeLessThanOrEqual(80);
    expect(y).toMatch(/^#\s+- thinking mode ON/m);
  });
});
