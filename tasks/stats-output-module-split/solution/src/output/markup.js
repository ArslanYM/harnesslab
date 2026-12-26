// Markdown and HTML renderers.
import { formatRows } from './columns.js';

function escapeMarkdown(text) {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

/** GitHub-flavoured Markdown table with alignment markers. */
export function renderMarkdown(rows, columns) {
  const marker = { left: ':---', right: '---:', center: ':---:' };
  const cells = formatRows(rows, columns);
  const lines = [
    `| ${columns.map(c => escapeMarkdown(c.label)).join(' | ')} |`,
    `| ${columns.map(c => marker[c.align]).join(' | ')} |`,
    ...cells.map(r => `| ${r.map(escapeMarkdown).join(' | ')} |`),
  ];
  return lines.join('\n') + '\n';
}

/** Escape &, <, >, " and ' for HTML text and attribute values. */
export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A <table> with a <thead> and <tbody>; non-left cells get a style="text-align:…" attribute. */
export function renderHtml(rows, columns) {
  const attr = c => (c.align === 'left' ? '' : ` style="text-align:${c.align}"`);
  const cells = formatRows(rows, columns);
  const head = columns.map(c => `<th${attr(c)}>${escapeHtml(c.label)}</th>`).join('');
  const body = cells.map(r => `    <tr>${r.map((v, i) => `<td${attr(columns[i])}>${escapeHtml(v)}</td>`).join('')}</tr>`);
  return ['<table>', `  <thead><tr>${head}</tr></thead>`, '  <tbody>', ...body, '  </tbody>', '</table>'].join('\n') + '\n';
}
