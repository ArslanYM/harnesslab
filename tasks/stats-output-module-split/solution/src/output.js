// Output for `qstat`: cell formatting, column handling and the text/markdown/html/csv/json renderers.
//
// render(rows, options) is the only entry point the rest of the app uses. `rows` is an array of
// plain objects; `options.columns` picks and describes the columns to show.

import { OutputError } from './output/errors.js';
import { registerFormat } from './output/values.js';
import { normalizeColumns } from './output/columns.js';
import { renderText } from './output/text.js';
import { renderMarkdown, renderHtml } from './output/markup.js';
import { renderCsv, renderJson } from './output/data.js';

export { OutputError, registerFormat };

const RENDERERS = {
  text: renderText,
  markdown: renderMarkdown,
  html: renderHtml,
  csv: renderCsv,
  json: renderJson,
};

export const FORMATS = Object.freeze(Object.keys(RENDERERS));

/**
 * Render rows. options: { format = 'text', columns, limit, ...renderer options }.
 * `limit` keeps only the first n rows. Unknown formats throw OutputError (code EOPTION).
 */
export function render(rows, options = {}) {
  const { format = 'text', columns, limit, ...rest } = options;
  const renderer = RENDERERS[format];
  if (!renderer) {
    throw new OutputError(`Unknown output format "${format}" (expected ${FORMATS.join(', ')})`, 'EOPTION');
  }
  if (!Array.isArray(rows)) throw new OutputError('rows must be an array', 'EOPTION');
  const shown = limit === undefined || limit === null ? rows : rows.slice(0, limit);
  const cols = normalizeColumns(columns, shown);
  return renderer(shown, cols, rest);
}
