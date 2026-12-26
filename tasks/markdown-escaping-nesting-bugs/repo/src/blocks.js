import { tokenize } from './lexer.js';
import { parseInline } from './inline.js';
import { MarkdownError } from './errors.js';

/**
 * Block parser: turns the token stream from lexer.js into a block AST.
 *
 *   { type: 'document', children }
 *   { type: 'heading', level, children }        children are inline nodes
 *   { type: 'paragraph', children }             children are inline nodes
 *   { type: 'code', lang, value }
 *   { type: 'hr' }
 *   { type: 'blockquote', children }            children are block nodes
 *   { type: 'list', ordered, start, tight, items }
 *   { type: 'item', children }                  children are block nodes
 *
 * Inline content is delegated to parseInline() from inline.js.
 */

export const DEFAULT_MAX_DEPTH = 8;

export function parseDocument(src, options = {}) {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new TypeError(`maxDepth must be a non-negative integer, got ${maxDepth}`);
  }
  const children = parseBlocks(tokenize(src), { depth: 0, maxDepth });
  return { type: 'document', children };
}

export function parseBlocks(tokens, ctx) {
  const blocks = [];
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    switch (tok.type) {
      case 'blank':
        i++;
        break;
      case 'heading':
        blocks.push({ type: 'heading', level: tok.level, children: parseInline(tok.text) });
        i++;
        break;
      case 'code':
        blocks.push({ type: 'code', lang: tok.lang, value: tok.value });
        i++;
        break;
      case 'hr':
        blocks.push({ type: 'hr' });
        i++;
        break;
      case 'quote':
        i = parseQuote(tokens, i, ctx, blocks);
        break;
      case 'item':
        i = parseList(tokens, i, ctx, blocks);
        break;
      case 'text':
        i = parseParagraph(tokens, i, blocks);
        break;
      default:
        throw new TypeError(`Unknown token type: ${tok.type}`);
    }
  }
  return blocks;
}

function enter(ctx, line) {
  if (ctx.depth + 1 > ctx.maxDepth) {
    throw new MarkdownError('Maximum nesting depth exceeded', line);
  }
  return { ...ctx, depth: ctx.depth + 1 };
}

function parseParagraph(tokens, start, blocks) {
  const lines = [];
  let i = start;
  while (i < tokens.length && tokens[i].type === 'text') {
    lines.push(tokens[i].text);
    i++;
  }
  // Keep trailing spaces on inner lines (they may form hard breaks) but not
  // at the very end of the paragraph.
  lines[lines.length - 1] = lines[lines.length - 1].trimEnd();
  blocks.push({ type: 'paragraph', children: parseInline(lines.join('\n')) });
  return i;
}

function parseQuote(tokens, start, ctx, blocks) {
  const inner = enter(ctx, tokens[start].line);
  const lines = [];
  let i = start;
  while (i < tokens.length && tokens[i].type === 'quote') {
    lines.push(tokens[i].text);
    i++;
  }
  const children = parseBlocks(tokenize(lines.join('\n'), tokens[start].line), inner);
  blocks.push({ type: 'blockquote', children });
  return i;
}

function nextNonBlank(tokens, from) {
  let k = from;
  while (k < tokens.length && tokens[k].type === 'blank') k++;
  return k;
}

function belongsToList(tok, first) {
  return tok !== undefined
    && tok.type === 'item'
    && tok.ordered === first.ordered
    && tok.indent < first.contentIndent;
}

/**
 * Collect the lines that belong to the list item at tokens[start]:
 * the item's own text plus every following line indented at least to the
 * item's content column. Blank lines are kept only when more indented
 * content follows them.
 */
function collectItem(tokens, start) {
  const item = tokens[start];
  const lines = [item.text];
  let sawInnerBlank = false;
  let i = start + 1;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.type === 'blank') {
      const k = nextNonBlank(tokens, i);
      if (k < tokens.length && tokens[k].indent >= item.contentIndent) {
        for (let b = i; b < k; b++) lines.push('');
        sawInnerBlank = true;
        i = k;
        continue;
      }
      break;
    }
    if (tok.indent >= item.contentIndent) {
      lines.push(tok.raw.slice(item.contentIndent));
      i++;
      continue;
    }
    break;
  }
  return { lines, end: i, sawInnerBlank };
}

function parseList(tokens, start, ctx, blocks) {
  const first = tokens[start];
  const inner = enter(ctx, first.line);
  const list = {
    type: 'list',
    ordered: first.ordered,
    start: first.ordered ? first.start : null,
    tight: true,
    items: [],
  };
  let i = start;
  while (belongsToList(tokens[i], first)) {
    const { lines, end, sawInnerBlank } = collectItem(tokens, i);
    if (sawInnerBlank) list.tight = false;
    const children = parseBlocks(tokenize(lines.join('\n'), tokens[i].line), inner);
    list.items.push({ type: 'item', children });
    i = end;
    if (i < tokens.length && tokens[i].type === 'blank') {
      const k = nextNonBlank(tokens, i);
      if (belongsToList(tokens[k], first)) {
        list.tight = false;
        i = k;
      }
    }
  }
  blocks.push(list);
  return i;
}
