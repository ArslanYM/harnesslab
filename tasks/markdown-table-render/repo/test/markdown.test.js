import test from 'node:test';
import assert from 'node:assert/strict';
import { renderList, renderTable } from '../src/markdown.js';

test('renders a list', () => {
  assert.equal(renderList(['a', 'b']), '- a\n- b');
});

test('renders a basic padded table', () => {
  const out = renderTable(
    [{ name: 'apple', qty: 3 }, { name: 'fig', qty: 12 }],
    [{ key: 'name', header: 'Name' }, { key: 'qty', header: 'Qty' }],
  );
  assert.equal(out, [
    '| Name  | Qty |',
    '| ----- | --- |',
    '| apple | 3   |',
    '| fig   | 12  |',
  ].join('\n'));
});
