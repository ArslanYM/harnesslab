// Plain-text invoice renderer.

function fmtDate(d) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtMoney(cents) {
  const neg = cents < 0;
  const [whole, frac] = (Math.abs(cents) / 100).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}$${grouped}.${frac}`;
}

export function renderInvoice({ number, issued, lines }) {
  const out = [`Invoice #${number} (${fmtDate(issued)})`];
  let total = 0;
  for (const l of lines) {
    total += l.cents;
    out.push(`  ${l.label}: ${fmtMoney(l.cents)}`);
  }
  out.push(`Total: ${fmtMoney(total)}`);
  return out.join('\n');
}
