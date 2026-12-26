import { parseDocument } from './blocks.js';
import { renderHtml } from './html.js';
import { buildToc, renderToc } from './toc.js';

export { parseDocument } from './blocks.js';
export { parseInline } from './inline.js';
export { renderHtml } from './html.js';
export { MarkdownError } from './errors.js';
export { buildToc, renderToc, slugify } from './toc.js';

/**
 * One-shot conversion. Options are passed to both the parser (maxDepth)
 * and the renderer (headingIds, safeLinks). With `toc: true` a table of
 * contents is prepended and heading ids are switched on.
 */
export function markdownToHtml(src, options = {}) {
  const doc = parseDocument(src, options);
  if (!options.toc) return renderHtml(doc, options);
  const toc = renderToc(buildToc(doc, { maxLevel: options.tocMaxLevel }));
  const body = renderHtml(doc, { ...options, headingIds: true });
  return toc ? `<nav>\n${toc}\n</nav>\n${body}` : body;
}
