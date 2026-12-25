import test from 'node:test';
import assert from 'node:assert/strict';
import { renderInvoice } from '../src/invoice.js';
import { renderReminder } from '../src/email.js';

test('invoice output', () => {
  const s = renderInvoice({
    number: 42,
    issued: new Date(Date.UTC(2026, 2, 7)),
    lines: [{ label: 'Hosting', cents: 123456 }, { label: 'Discount', cents: -500 }],
  });
  assert.equal(s, 'Invoice #42 (2026-03-07)\n  Hosting: $1,234.56\n  Discount: -$5.00\nTotal: $1,229.56');
});

test('reminder output', () => {
  const s = renderReminder({ name: 'Ada', dueDate: new Date(Date.UTC(2026, 0, 5)), balanceCents: 9905 });
  assert.equal(s, 'Hi Ada, your balance of $99.05 is due on Jan 5, 2026.');
});
