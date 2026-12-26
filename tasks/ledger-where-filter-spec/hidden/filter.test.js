import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFilter, fieldsOf, FilterSyntaxError } from '../src/filter.js';
import { run } from '../src/cli.js';

const match = (expr, record) => compileFilter(expr)(record);

function syntaxError(expr) {
  try {
    compileFilter(expr);
  } catch (err) {
    return err;
  }
  assert.fail(`expected "${expr}" to throw`);
}

test('comparison operators and their aliases', () => {
  const r = { n: '10' };
  assert.equal(match('n = 10', r), true);
  assert.equal(match('n == 10', r), true);
  assert.equal(match('n != 10', r), false);
  assert.equal(match('n <> 9', r), true);
  assert.equal(match('n < 10', r), false);
  assert.equal(match('n <= 10', r), true);
  assert.equal(match('n > 9.5', r), true);
  assert.equal(match('n >= 10.01', r), false);
  assert.equal(match('n > -3', r), true);
});

test('numbers compare numerically when both sides are numeric', () => {
  assert.equal(match('amount > 9', { amount: '10' }), true); // would be false as strings
  assert.equal(match('code = 7', { code: '007' }), true);
  assert.equal(match('x = "1e3"', { x: '1000' }), true);
  assert.equal(match('a < b', { a: ' 2 ', b: '10' }), true);
  assert.equal(match('qty = 5', { qty: 5 }), true);
});

test('non-numeric values compare as trimmed, case-insensitive strings', () => {
  assert.equal(match('payee = "acme corp"', { payee: '  Acme Corp ' }), true);
  assert.equal(match('payee < "b"', { payee: 'Acme' }), true);
  assert.equal(match('payee > "B"', { payee: 'acme' }), false);
  assert.equal(match('v = 10', { v: '10 apples' }), false);
  assert.equal(match('v > 9', { v: 'abc' }), true); // "abc" > "9" as strings
});

test('empty values: equality, ordering, contains', () => {
  assert.equal(match('note = ""', { note: '   ' }), true);
  assert.equal(match('note = ""', {}), true);
  assert.equal(match('note != ""', { note: 'x' }), true);
  assert.equal(match('a = b', { a: '', b: null }), true);
  assert.equal(match('amount < 5', { amount: '' }), false);
  assert.equal(match('amount >= 5', {}), false);
  assert.equal(match('note contains ""', { note: 'abc' }), false);
  assert.equal(match('note contains "a"', { note: '' }), false);
  assert.equal(match('n = 0', { n: '' }), false);
});

test('is empty / is not empty', () => {
  assert.equal(match('memo is empty', { memo: ' ' }), true);
  assert.equal(match('memo is empty', {}), true);
  assert.equal(match('memo IS NOT EMPTY', { memo: 'x' }), true);
  assert.equal(match('memo is not empty', { memo: '' }), false);
  assert.equal(match('n is empty', { n: 0 }), false);
});

test('a field missing from the record is empty, even if it names an Object.prototype property', () => {
  assert.equal(match('toString is empty', {}), true);
  assert.equal(match('constructor = ""', {}), true);
});

test('contains and startswith are case-insensitive substring tests', () => {
  assert.equal(match('payee contains "CORP"', { payee: 'Acme Corp' }), true);
  assert.equal(match('payee startswith "acme"', { payee: '  ACME Corp' }), true);
  assert.equal(match('payee startswith "corp"', { payee: 'Acme Corp' }), false);
  assert.equal(match('ref contains 12', { ref: 'INV-0120' }), true);
  assert.equal(match('ref contains 1.0', { ref: 'v1.05' }), true);
});

test('in (...) uses the same equality as =', () => {
  assert.equal(match('category in ("Food", "travel")', { category: 'food' }), true);
  assert.equal(match('category in ("food")', { category: 'office' }), false);
  assert.equal(match('n in (1, 2, 3.0)', { n: '3' }), true);
  assert.equal(match('n in ("", 4)', { n: '' }), true);
});

test('not, and, or precedence and parentheses', () => {
  const r = { a: '1', b: '2', c: '3' };
  assert.equal(match('a = 1 or b = 9 and c = 9', r), true);
  assert.equal(match('(a = 1 or b = 9) and c = 9', r), false);
  assert.equal(match('not a = 1 or b = 2', r), true);
  assert.equal(match('not (a = 1 or b = 2)', r), false);
  assert.equal(match('not not a = 1', r), true);
  assert.equal(match('a = 1 and not b = 3 and c = 3', r), true);
  assert.equal(match('((a = 2) or ((b = 2)))', r), true);
});

test('keywords are case-insensitive, identifiers that merely contain keywords are fields', () => {
  const r = { android: 'x', order: '5', Notes: 'hi' };
  assert.equal(match('android = "x" AND order > 4 Or Notes is empty', r), true);
  assert.equal(match('NOT Notes Contains "H"', r), false);
  assert.equal(match('order IN (5) and Notes STARTSWITH "h"', r), true);
});

test('backtick field names and field-to-field comparison', () => {
  const r = { 'unit price': '2.5', 'list price': '3', and: 'yes' };
  assert.equal(match('`unit price` < `list price`', r), true);
  assert.equal(match('`and` = "yes"', r), true);
  assert.equal(match('5 > `unit price`', r), true);
});

test('string literals: single or double quotes and backslash escapes', () => {
  assert.equal(match('s = "say \\"hi\\""', { s: 'say "hi"' }), true);
  assert.equal(match("s = 'it\\'s'", { s: "it's" }), true);
  assert.equal(match('s = "a\\\\b"', { s: 'a\\b' }), true);
  assert.equal(match('s = "\\n"', { s: 'n' }), true);
  assert.equal(match("s = 'say \"x\"'", { s: 'say "x"' }), true);
});

test('fieldsOf lists distinct fields in order of first appearance', () => {
  assert.deepEqual(fieldsOf('b = 1 or (a > b and not `c d` in (1)) or a is empty'), ['b', 'a', 'c d']);
  assert.deepEqual(fieldsOf('1 = 1'), []);
  assert.deepEqual(fieldsOf('x contains "y" AND z startswith x'), ['x', 'z']);
});

test('lexical errors carry the documented message and position', () => {
  let e = syntaxError('amount > 5 & x = 1');
  assert.ok(e instanceof FilterSyntaxError);
  assert.ok(e instanceof Error);
  assert.equal(e.name, 'FilterSyntaxError');
  assert.equal(e.position, 11);
  assert.equal(e.message, 'Unexpected character "&" at position 11');

  e = syntaxError('name = "abc');
  assert.equal(e.position, 7);
  assert.equal(e.message, 'Unterminated string at position 7');

  e = syntaxError('name = "abc\\');
  assert.equal(e.message, 'Unterminated string at position 7');

  e = syntaxError('x = 1 and `unit price > 2');
  assert.equal(e.message, 'Unterminated field name at position 10');

  e = syntaxError('`` = 1');
  assert.equal(e.message, 'Empty field name at position 0');

  e = syntaxError('a ! b');
  assert.equal(e.message, 'Unexpected character "!" at position 2');
});

test('parse errors carry the documented message and position', () => {
  const cases = [
    ['amount >', 'Unexpected end of expression at position 8'],
    ['', 'Unexpected end of expression at position 0'],
    ['   ', 'Unexpected end of expression at position 3'],
    ['(a = 1', 'Unexpected end of expression at position 6'],
    ['a = 1)', 'Unexpected token ")" at position 5'],
    ['a = 1 b = 2', 'Unexpected token "b" at position 6'],
    ['a', 'Unexpected end of expression at position 1'],
    ['a and b = 1', 'Unexpected token "and" at position 2'],
    ['a = = 1', 'Unexpected token "=" at position 4'],
    ['a in ()', 'Unexpected token ")" at position 6'],
    ['a in (b)', 'Unexpected token "b" at position 6'],
    ['a in (1,)', 'Unexpected token ")" at position 8'],
    ['a is not 5', 'Unexpected token "5" at position 9'],
    ['a not in (1)', 'Unexpected token "not" at position 2'],
    ['OR a = 1', 'Unexpected token "OR" at position 0'],
    ['a = 1 and', 'Unexpected end of expression at position 9'],
    ['a = "x" "y"', 'Unexpected token ""y"" at position 8'],
  ];
  for (const [expr, message] of cases) {
    const e = syntaxError(expr);
    assert.ok(e instanceof FilterSyntaxError, expr);
    assert.equal(e.message, message, expr);
  }
});

test('errors are raised when compiling, not when the predicate runs; fieldsOf raises them too', () => {
  assert.throws(() => compileFilter('a ='), FilterSyntaxError);
  assert.throws(() => fieldsOf('a = 1 )'), e => e instanceof FilterSyntaxError && e.position === 6);
  const f = compileFilter('a = 1');
  assert.equal(typeof f, 'function');
  assert.equal(f({ a: '1' }), true);
});

const LEDGER = [
  'date,payee,category,amount,memo',
  '2026-01-03,Acme Corp,office,120.50,',
  '2026-01-04,Bean Bar,food,4.20,latte',
  '2026-01-09,Acme Corp,office,80,refund?',
  '2026-01-12,Rail Co,travel,310,',
  '',
].join('\n');

function exec(argv) {
  let out = '';
  let err = '';
  const code = run(argv, {
    readFile: () => LEDGER,
    stdout: { write: s => { out += s; } },
    stderr: { write: s => { err += s; } },
  });
  return { code, out, err };
}

test('CLI: several --where options must all match', () => {
  const r = exec(['-w', 'memo is empty', '-w', 'payee contains "co"', '--list', 'payee,amount', '-f', 'csv', 'l.csv']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'payee,amount\nAcme Corp,120.50\nRail Co,310\n');
});

test('CLI: unknown column and syntax errors in --where', () => {
  const unknown = exec(['--where', 'cost > 1', 'l.csv']);
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /Unknown column "cost" in --where/);
  const bad = exec(['--where', 'amount >', 'l.csv']);
  assert.equal(bad.code, 2);
  assert.equal(bad.err, 'ledger: invalid --where expression: Unexpected end of expression at position 8\n');
});
