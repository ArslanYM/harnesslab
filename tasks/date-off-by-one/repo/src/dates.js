// Date helpers used by the invoice renderer.

export function formatDate(date) {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  return `${y}-${m}-${d}`;
}

export function addDays(date, n) {
  date.setDate(date.getDate() + n);
  return date;
}
