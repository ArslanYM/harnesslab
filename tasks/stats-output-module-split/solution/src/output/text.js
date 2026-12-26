// Plain-text table renderer.
import { OutputError } from './errors.js';
import { computeWidths, formatRows, pad, truncate } from './columns.js';

/**
 * Plain-text table. border "none": columns separated by two spaces, a dashed rule under the
 * header. border "ascii": +---+ frame with | separators. Trailing spaces are trimmed (none only).
 */
export function renderText(rows, columns, { border = 'none' } = {}) {
  const cells = formatRows(rows, columns);
  const widths = computeWidths(columns, cells.map(r => r));
  const labels = columns.map((c, i) => truncate(c.label, widths[i]));
  if (border === 'ascii') {
    const rule = `+${widths.map(w => '-'.repeat(w + 2)).join('+')}+`;
    const line = parts => `| ${parts.map((p, i) => pad(p, widths[i], columns[i].align)).join(' | ')} |`;
    const out = [rule, line(labels), rule, ...cells.map(line)];
    if (cells.length) out.push(rule);
    return out.join('\n') + '\n';
  }
  if (border !== 'none') throw new OutputError(`Unknown border style "${border}"`, 'EOPTION');
  const line = parts => parts.map((p, i) => pad(p, widths[i], columns[i].align)).join('  ').trimEnd();
  return [line(labels), widths.map(w => '-'.repeat(w)).join('  '), ...cells.map(line)].join('\n') + '\n';
}
