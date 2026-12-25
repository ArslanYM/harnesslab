import { describe, it, expect } from 'vitest';
import { applyEdit } from '../src/agent/tools/edit-match.ts';

describe('applyEdit — exact-once search & replace', () => {
  it('STEP 1: rejects an empty oldStr', () => {
    const r = applyEdit('abc', '', 'x');
    expect(r.ok).toBe(false);
  });

  it('STEP 3a: zero matches → error mentions "not found"', () => {
    const r = applyEdit('const a = 1;', 'b = 2', 'b = 3');
    expect(r).toEqual({ ok: false, error: expect.stringContaining('not found') });
  });

  it('STEP 3b: two matches → error says "2 matches" and asks for more context', () => {
    const r = applyEdit('x = 1;\nx = 1;\n', 'x = 1', 'x = 2');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain('2 matches');
      expect(r.error).toContain('add more surrounding context');
    }
  });

  it('STEP 4: replaces a single match', () => {
    expect(applyEdit('const a = 1;\nconst b = 2;\n', 'b = 2', 'b = 3'))
      .toEqual({ ok: true, content: 'const a = 1;\nconst b = 3;\n' });
  });

  it('newStr may be empty (deletes the match)', () => {
    expect(applyEdit('keep DELETE_ME keep', ' DELETE_ME', '')).toEqual({ ok: true, content: 'keep keep' });
  });

  it('non-ASCII text is replaced correctly', () => {
    expect(applyEdit('naïve café', 'café', 'tea')).toEqual({ ok: true, content: 'naïve tea' });
  });

  it('"$&" in newStr is inserted literally (the String.replace trap)', () => {
    expect(applyEdit('price = X', 'X', '$&100')).toEqual({ ok: true, content: 'price = $&100' });
  });

  it('CRLF file: a \\n-based oldStr does not match, and the error mentions line endings', () => {
    const r = applyEdit('line1\r\nline2\r\n', 'line1\nline2', 'x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/line ending/i);
  });
});
