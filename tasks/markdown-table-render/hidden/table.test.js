import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTable } from '../src/markdown.js';

test('basic table pads to the widest cell, minimum width 3', () => {
  const out = renderTable(
    [{ name: 'apple', qty: 3 }, { name: 'fig', qty: 12 }],
    [{ key: 'name', header: 'Name' }, { key: 'qty', header: 'Qty' }],
  );
  assert.equal(out, '| Name  | Qty |\n| ----- | --- |\n| apple | 3   |\n| fig   | 12  |');
});

test('header defaults to the key; missing/null/undefined values are empty', () => {
  const out = renderTable([{ a: 1 }, { a: null, b: undefined }], [{ key: 'a' }, { key: 'b' }]);
  assert.equal(out, '| a   | b   |\n| --- | --- |\n| 1   |     |\n|     |     |');
});

test('alignment markers and padding for left, right and center', () => {
  const out = renderTable(
    [{ l: 'x', r: 'y', c: 'z' }, { l: 'longer', r: 'longer', c: 'ab' }],
    [
      { key: 'l', header: 'L', align: 'left' },
      { key: 'r', header: 'R', align: 'right' },
      { key: 'c', header: 'Center', align: 'center' },
    ],
  );
  assert.equal(out, [
    '| L      |      R | Center |',
    '| :----- | -----: | :----: |',
    '| x      |      y |   z    |',
    '| longer | longer |   ab   |',
  ].join('\n'));
});

test('center puts the extra space on the right', () => {
  const out = renderTable([{ v: 'ab' }], [{ key: 'v', header: 'Value', align: 'center' }]);
  assert.equal(out, '| Value |\n| :---: |\n|  ab   |');
});

test('pipes are escaped and newlines become <br>, widths use escaped text', () => {
  const out = renderTable([{ v: 'a|b' }, { v: 'x\ny' }], [{ key: 'v', header: 'V' }]);
  assert.equal(out, '| V      |\n| ------ |\n| a\\|b   |\n| x<br>y |');
});

test('other markdown characters are not escaped', () => {
  const out = renderTable([{ v: '*a_b*' }], [{ key: 'v' }]);
  assert.equal(out, '| v     |\n| ----- |\n| *a_b* |');
});

test('compact option disables padding', () => {
  const out = renderTable(
    [{ a: 'hello', b: 1, c: 2, d: 3 }],
    [{ key: 'a' }, { key: 'b', align: 'left' }, { key: 'c', align: 'right' }, { key: 'd', align: 'center' }],
    { compact: true },
  );
  assert.equal(out, '| a | b | c | d |\n| --- | :-- | --: | :-: |\n| hello | 1 | 2 | 3 |');
});

test('no rows renders header and separator only', () => {
  assert.equal(renderTable([], [{ key: 'id', header: 'ID' }]), '| ID  |\n| --- |');
});

test('errors for empty columns and invalid align', () => {
  assert.throws(() => renderTable([{ a: 1 }], []), { message: 'renderTable: at least one column is required' });
  assert.throws(() => renderTable([], [{ key: 'a', align: 'middle' }]), { message: 'renderTable: invalid align "middle"' });
});
