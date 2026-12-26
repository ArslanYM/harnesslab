import { tokenize } from './lexer.js';
import { parseInline } from './inline.js';
import { MarkdownError } from './errors.js';

export const DEFAULT_MAX_DEPTH = 8;

function retokenize(lines, firstLine) {
  return tokenize(lines.join('\n'), firstLine);
}

/** Context for one level deeper, or a MarkdownError past maxDepth. */
function enter(ctx, line) {
  if (ctx.depth + 1 > ctx.maxDepth) throw new MarkdownError('Maximum nesting depth exceeded', line);
  return { depth: ctx.depth + 1, maxDepth: ctx.maxDepth };
}

function nextNonBlank(tokens, from) {
  let k = from;
  while (k < tokens.length && tokens[k].type === 'blank') k++;
  return k;
}

function belongsToList(tok, first) {
  return tok !== undefined && tok.type === 'item'
    && tok.ordered === first.ordered && tok.indent < first.contentIndent;
}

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
    if (tok.indent < item.contentIndent) break;
    lines.push(tok.raw.slice(item.contentIndent));
    i++;
  }
  return { lines, end: i, sawInnerBlank };
}

function parseList(tokens, start, ctx, blocks) {
  const first = tokens[start];
  const list = {
    type: 'list', ordered: first.ordered,
    start: first.ordered ? first.start : null, tight: true, items: [],
  };
  const inner = enter(ctx, first.line);
  let i = start;
  while (belongsToList(tokens[i], first)) {
    const { lines, end, sawInnerBlank } = collectItem(tokens, i);
    if (sawInnerBlank) list.tight = false;
    list.items.push({ type: 'item', children: parseBlocks(retokenize(lines, tokens[i].line), inner) });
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

function parseQuote(tokens, start, ctx, blocks) {
  const lines = [];
  let i = start;
  while (i < tokens.length && tokens[i].type === 'quote') lines.push(tokens[i++].text);
  const inner = enter(ctx, tokens[start].line);
  const children = parseBlocks(retokenize(lines, tokens[start].line), inner);
  blocks.push({ type: 'blockquote', children });
  return i;
}

function parseParagraph(tokens, start, blocks) {
  const lines = [];
  let i = start;
  while (i < tokens.length && tokens[i].type === 'text') lines.push(tokens[i++].text);
  lines[lines.length - 1] = lines[lines.length - 1].trimEnd();
  blocks.push({ type: 'paragraph', children: parseInline(lines.join('\n')) });
  return i;
}

/**
 * Block AST: heading { level, children }, paragraph { children },
 * code { lang, value }, hr, blockquote { children },
 * list { ordered, start, tight, items: [{ type: 'item', children }] }.
 *
 * `ctx` is { depth, maxDepth }: entering a blockquote or a list goes one
 * level deeper and throws a MarkdownError once depth would exceed maxDepth.
 */
export function parseBlocks(tokens, ctx = { depth: 0, maxDepth: DEFAULT_MAX_DEPTH }) {
  const blocks = [];
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.type === 'blank') {
      i++;
    } else if (tok.type === 'heading') {
      blocks.push({ type: 'heading', level: tok.level, children: parseInline(tok.text) });
      i++;
    } else if (tok.type === 'code') {
      blocks.push({ type: 'code', lang: tok.lang, value: tok.value });
      i++;
    } else if (tok.type === 'hr') {
      blocks.push({ type: 'hr' });
      i++;
    } else if (tok.type === 'quote') {
      i = parseQuote(tokens, i, ctx, blocks);
    } else if (tok.type === 'item') {
      i = parseList(tokens, i, ctx, blocks);
    } else if (tok.type === 'text') {
      i = parseParagraph(tokens, i, blocks);
    } else {
      throw new TypeError(`Unknown token type: ${tok.type}`);
    }
  }
  return blocks;
}
