/**
 * markdown.js - the whole parsing side of the engine in one file:
 *
 *   1. MarkdownError
 *   2. the block lexer      (source text -> line tokens)
 *   3. the inline parser    (paragraph text -> inline nodes)
 *   4. the block parser     (line tokens -> block AST)
 *   5. parse()              (public entry point)
 *
 * Rendering lives in html.js.
 */

// ---------------------------------------------------------------------------
// 1. Errors
// ---------------------------------------------------------------------------

export class MarkdownError extends Error {
  constructor(message, line) {
    super(`${message} at line ${line}`);
    this.name = 'MarkdownError';
    this.line = line;
  }
}

// ---------------------------------------------------------------------------
// Shared parser state. The block parser sets `lineOffset` while it
// re-tokenizes the content of list items and blockquotes so that error line
// numbers point into the original document, and tracks nesting in
// `depth` / `maxDepth`.
// ---------------------------------------------------------------------------

export const DEFAULT_MAX_DEPTH = 8;

let lineOffset = 0;
let depth = 0;
let maxDepth = DEFAULT_MAX_DEPTH;

// ---------------------------------------------------------------------------
// 2. Block lexer
// ---------------------------------------------------------------------------

const HEADING_RE = /^(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/;
const FENCE_CLOSE_RE = /^(`{3,}|~{3,})[ \t]*$/;
const HR_RE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE_RE = /^> ?(.*)$/;
const BULLET_RE = /^( *)([-*+])(?: +(.*))?$/;
const ORDERED_RE = /^( *)(\d{1,9})([.)])(?: +(.*))?$/;
const TAB_WIDTH = 4;

/** Replace tabs with spaces up to the next multiple of four columns. */
export function expandTabs(line) {
  if (!line.includes('\t')) return line;
  let out = '';
  for (const ch of line) {
    out += ch === '\t' ? ' '.repeat(TAB_WIDTH - (out.length % TAB_WIDTH)) : ch;
  }
  return out;
}

function countIndent(line) {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

function stripClosingHashes(text) {
  if (/^#+$/.test(text)) return '';
  return text.replace(/[ \t]+#+[ \t]*$/, '');
}

function findFenceEnd(lines, from, opener) {
  for (let i = from; i < lines.length; i++) {
    const m = FENCE_CLOSE_RE.exec(lines[i]);
    if (m && m[1][0] === opener[0] && m[1].length >= opener.length) return i;
  }
  return -1;
}

function listItemToken(raw, line) {
  const bullet = BULLET_RE.exec(raw);
  if (bullet) {
    const indent = bullet[1].length;
    return {
      type: 'item', ordered: false, start: null, marker: bullet[2],
      indent, contentIndent: indent + bullet[2].length + 1,
      text: bullet[3] ?? '', raw, line,
    };
  }
  const ordered = ORDERED_RE.exec(raw);
  if (ordered) {
    const indent = ordered[1].length;
    const marker = ordered[2] + ordered[3];
    return {
      type: 'item', ordered: true, start: Number(ordered[2]), marker,
      indent, contentIndent: indent + marker.length + 1,
      text: ordered[4] ?? '', raw, line,
    };
  }
  return null;
}

/**
 * Split source text into line tokens:
 *   blank | heading | code | hr | quote | item | text
 * Each token has `raw`, `indent` and a 1-based `line`. Block constructs
 * other than list items are only recognised at indent 0.
 */
export function tokenize(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n').map(expandTabs);
  const tokens = [];
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = lineOffset + i + 1;
    if (raw.trim() === '') {
      tokens.push({ type: 'blank', raw: '', indent: 0, line });
      i++;
      continue;
    }
    const indent = countIndent(raw);
    if (indent === 0) {
      const fence = FENCE_OPEN_RE.exec(raw);
      if (fence) {
        const end = findFenceEnd(lines, i + 1, fence[1]);
        if (end === -1) throw new MarkdownError('Unclosed code fence', line);
        tokens.push({
          type: 'code', lang: fence[2] || null,
          value: lines.slice(i + 1, end).join('\n'), raw, indent, line,
        });
        i = end + 1;
        continue;
      }
      const heading = HEADING_RE.exec(raw);
      if (heading) {
        tokens.push({
          type: 'heading', level: heading[1].length,
          text: stripClosingHashes(heading[2] ?? ''), raw, indent, line,
        });
        i++;
        continue;
      }
      if (HR_RE.test(raw)) {
        tokens.push({ type: 'hr', raw, indent, line });
        i++;
        continue;
      }
      const quote = QUOTE_RE.exec(raw);
      if (quote) {
        tokens.push({ type: 'quote', text: quote[1], raw, indent, line });
        i++;
        continue;
      }
    }
    const item = listItemToken(raw, line);
    if (item) {
      tokens.push(item);
      i++;
      continue;
    }
    tokens.push({ type: 'text', text: raw.slice(indent), raw, indent, line });
    i++;
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// 3. Inline parser
// ---------------------------------------------------------------------------

const ESCAPABLE = new Set('\\`*_[]()#+-.!<>~|');
const LINK_RE = /^\[([^\]]*)\]\(([^()\s]*)(?:\s+"([^"]*)")?\)/;

function isSpace(ch) {
  return ch === undefined || ch === ' ' || ch === '\t' || ch === '\n';
}

/**
 * Find the closing `delim` for an opener that ends at `from`. The closer
 * must not be preceded by whitespace and the content must not be empty.
 */
function findCloser(text, delim, from) {
  let k = text.indexOf(delim, from + 1);
  while (k !== -1) {
    if (!isSpace(text[k - 1]) && text[k - 1] !== '\\') return k;
    k = text.indexOf(delim, k + 1);
  }
  return -1;
}

/**
 * Inline nodes: text, code, em, strong, link { href, title, children },
 * break. Adjacent text is merged. Links are not allowed inside links.
 */
export function parseInline(text, allowLinks = true) {
  const nodes = [];
  let buf = '';
  const flush = () => {
    if (buf) nodes.push({ type: 'text', value: buf });
    buf = '';
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      if (next === '\n') {
        flush();
        nodes.push({ type: 'break' });
        i += 2;
        continue;
      }
      if (ESCAPABLE.has(next)) {
        buf += next;
        i += 2;
        continue;
      }
    }
    if (ch === ' ' && text.startsWith('  \n', i)) {
      flush();
      nodes.push({ type: 'break' });
      i += 3;
      continue;
    }
    if (ch === '`') {
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        nodes.push({ type: 'code', value: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }
    if (ch === '[' && allowLinks) {
      const m = LINK_RE.exec(text.slice(i));
      if (m) {
        flush();
        nodes.push({
          type: 'link',
          href: m[2],
          title: m[3] ?? null,
          children: parseInline(m[1], false),
        });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '*' || ch === '_') {
      const delim = text[i + 1] === ch ? ch + ch : ch;
      const contentStart = i + delim.length;
      if (!isSpace(text[contentStart])) {
        const close = findCloser(text, delim, contentStart - 1);
        if (close > contentStart) {
          flush();
          nodes.push({
            type: delim.length === 2 ? 'strong' : 'em',
            children: parseInline(text.slice(contentStart, close), allowLinks),
          });
          i = close + delim.length;
          continue;
        }
      }
      buf += delim;
      i += delim.length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return nodes;
}

// ---------------------------------------------------------------------------
// 4. Block parser
// ---------------------------------------------------------------------------

function retokenize(lines, firstLine) {
  const saved = lineOffset;
  lineOffset = firstLine - 1;
  try {
    return tokenize(lines.join('\n'));
  } finally {
    lineOffset = saved;
  }
}

function nested(line, fn) {
  if (depth + 1 > maxDepth) throw new MarkdownError('Maximum nesting depth exceeded', line);
  depth++;
  try {
    return fn();
  } finally {
    depth--;
  }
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

function parseList(tokens, start, blocks) {
  const first = tokens[start];
  const list = {
    type: 'list', ordered: first.ordered,
    start: first.ordered ? first.start : null, tight: true, items: [],
  };
  let i = start;
  nested(first.line, () => {
    while (belongsToList(tokens[i], first)) {
      const { lines, end, sawInnerBlank } = collectItem(tokens, i);
      if (sawInnerBlank) list.tight = false;
      list.items.push({ type: 'item', children: parseBlocks(retokenize(lines, tokens[i].line)) });
      i = end;
      if (i < tokens.length && tokens[i].type === 'blank') {
        const k = nextNonBlank(tokens, i);
        if (belongsToList(tokens[k], first)) {
          list.tight = false;
          i = k;
        }
      }
    }
  });
  blocks.push(list);
  return i;
}

function parseQuote(tokens, start, blocks) {
  const lines = [];
  let i = start;
  while (i < tokens.length && tokens[i].type === 'quote') lines.push(tokens[i++].text);
  const children = nested(tokens[start].line, () => parseBlocks(retokenize(lines, tokens[start].line)));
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
 */
export function parseBlocks(tokens) {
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
      i = parseQuote(tokens, i, blocks);
    } else if (tok.type === 'item') {
      i = parseList(tokens, i, blocks);
    } else if (tok.type === 'text') {
      i = parseParagraph(tokens, i, blocks);
    } else {
      throw new TypeError(`Unknown token type: ${tok.type}`);
    }
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// 5. Public entry point
// ---------------------------------------------------------------------------

/** Parse a markdown document. Options: { maxDepth } (default 8). */
export function parse(src, options = {}) {
  const limit = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isInteger(limit) || limit < 0) {
    throw new TypeError(`maxDepth must be a non-negative integer, got ${limit}`);
  }
  lineOffset = 0;
  depth = 0;
  maxDepth = limit;
  return { type: 'document', children: parseBlocks(tokenize(src)) };
}
