// Shared formatting helpers. All dates use UTC.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = n => String(n).padStart(2, '0');

export function formatIsoDate(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function formatLongDate(date) {
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function formatCurrency(cents, { negative = 'minus' } = {}) {
  const [whole, frac] = (Math.abs(cents) / 100).toFixed(2).split('.');
  const body = `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
  if (cents >= 0) return body;
  return negative === 'parens' ? `(${body})` : `-${body}`;
}

export function formatPercent(ratio) {
  return `${(ratio * 100).toFixed(1)}%`;
}
