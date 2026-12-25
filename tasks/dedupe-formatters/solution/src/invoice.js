// Plain-text invoice renderer.
import { formatIsoDate, formatCurrency } from './format.js';

export function renderInvoice({ number, issued, lines }) {
  const out = [`Invoice #${number} (${formatIsoDate(issued)})`];
  let total = 0;
  for (const l of lines) {
    total += l.cents;
    out.push(`  ${l.label}: ${formatCurrency(l.cents)}`);
  }
  out.push(`Total: ${formatCurrency(total)}`);
  return out.join('\n');
}
