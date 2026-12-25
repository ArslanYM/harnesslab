// Monthly revenue report.

const pad2 = n => (n < 10 ? '0' + n : '' + n);

function dateStr(date) {
  return date.getUTCFullYear() + '-' + pad2(date.getUTCMonth() + 1) + '-' + pad2(date.getUTCDate());
}

function money(cents) {
  let s = String(Math.round(Math.abs(cents)));
  while (s.length < 3) s = '0' + s;
  let whole = s.slice(0, -2);
  const frac = s.slice(-2);
  let grouped = '';
  while (whole.length > 3) {
    grouped = ',' + whole.slice(-3) + grouped;
    whole = whole.slice(0, -3);
  }
  const body = '$' + whole + grouped + '.' + frac;
  return cents < 0 ? '(' + body + ')' : body;
}

function percent(ratio) {
  return (ratio * 100).toFixed(1) + '%';
}

export function renderReport({ from, to, revenueCents, previousCents }) {
  const change = previousCents === 0 ? 0 : (revenueCents - previousCents) / previousCents;
  return [
    `Revenue ${dateStr(from)} to ${dateStr(to)}`,
    `This period: ${money(revenueCents)}`,
    `Previous: ${money(previousCents)}`,
    `Change: ${percent(change)}`,
  ].join('\n');
}
