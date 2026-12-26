/**
 * Public parsing entry point. The pieces live in:
 *   errors.js  MarkdownError
 *   lexer.js   tokenize, expandTabs
 *   inline.js  parseInline
 *   blocks.js  parseBlocks, DEFAULT_MAX_DEPTH
 */
import { tokenize } from './lexer.js';
import { parseBlocks, DEFAULT_MAX_DEPTH } from './blocks.js';

export { MarkdownError } from './errors.js';
export { tokenize, expandTabs } from './lexer.js';
export { parseInline } from './inline.js';
export { parseBlocks, DEFAULT_MAX_DEPTH } from './blocks.js';

/** Parse a markdown document. Options: { maxDepth } (default 8). */
export function parse(src, options = {}) {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new TypeError(`maxDepth must be a non-negative integer, got ${maxDepth}`);
  }
  return { type: 'document', children: parseBlocks(tokenize(src), { depth: 0, maxDepth }) };
}
