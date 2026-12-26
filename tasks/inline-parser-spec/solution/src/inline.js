/**
 * Inline parser: turns the text of a paragraph or heading into inline nodes.
 *
 *   { type: 'text', value }
 *   { type: 'code', value }
 *   { type: 'em' | 'strong' | 'del', children }
 *   { type: 'link', href, title, children }   title is a string or null
 *   { type: 'break' }
 *
 * The parser works on index ranges of the original string so that
 * "the character before" a delimiter always means the raw source character.
 */

const PUNCTUATION = new Set('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~');
const WHITESPACE = new Set([' ', '\t', '\n']);
const DELIMITER_TYPES = { '**': 'strong', '*': 'em', '~~': 'del' };
const AUTOLINK_RE = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i;

export function parseInline(text) {
  const src = String(text);
  const { nodes } = parseRange(src, 0, src.length, { links: true }, null);
  return normalize(nodes);
}

/** Index of the next backtick run of exactly `n` backticks in [from, end), or -1. */
function findBacktickRun(src, from, end, n) {
  let k = from;
  while (k < end) {
    if (src[k] !== '`') {
      k++;
      continue;
    }
    let j = k;
    while (j < end && src[j] === '`') j++;
    if (j - k === n) return k;
    k = j;
  }
  return -1;
}

function runEnd(src, from, end, ch) {
  let j = from;
  while (j < end && src[j] === ch) j++;
  return j;
}

function canClose(src, i, start, end, closer) {
  return closer !== null
    && i > start
    && i + closer.length <= end
    && src.startsWith(closer, i)
    && !WHITESPACE.has(src[i - 1]);
}

function delimiterAt(src, i, end) {
  if (src[i] === '*') return i + 1 < end && src[i + 1] === '*' ? '**' : '*';
  if (src[i] === '~') return i + 1 < end && src[i + 1] === '~' ? '~~' : null;
  return null;
}

/**
 * Parse src[start, end). When `closer` is set we are inside an open
 * delimiter and stop as soon as it can close.
 * Returns { nodes, pos, closed }.
 */
function parseRange(src, start, end, opts, closer) {
  const nodes = [];
  const text = (value) => nodes.push({ type: 'text', value });
  let i = start;

  while (i < end) {
    if (canClose(src, i, start, end, closer)) {
      return { nodes, pos: i + closer.length, closed: true };
    }

    const ch = src[i];

    if (ch === '\\') {
      const next = i + 1 < end ? src[i + 1] : '';
      if (next === '\n') {
        nodes.push({ type: 'break' });
        i += 2;
      } else if (next !== '' && PUNCTUATION.has(next)) {
        text(next);
        i += 2;
      } else {
        text('\\');
        i += 1;
      }
      continue;
    }

    if (ch === ' ') {
      const j = runEnd(src, i, end, ' ');
      if (j < end && src[j] === '\n') {
        if (j - i >= 2) nodes.push({ type: 'break' });
        else text('\n');
        i = j + 1;
      } else {
        text(src.slice(i, j));
        i = j;
      }
      continue;
    }

    if (ch === '`') {
      const j = runEnd(src, i, end, '`');
      const n = j - i;
      const close = findBacktickRun(src, j, end, n);
      if (close === -1) {
        text(src.slice(i, j));
        i = j;
        continue;
      }
      let value = src.slice(j, close).replace(/\n/g, ' ');
      if (value.length >= 2 && value[0] === ' ' && value[value.length - 1] === ' ' && /[^ ]/.test(value)) {
        value = value.slice(1, -1);
      }
      nodes.push({ type: 'code', value });
      i = close + n;
      continue;
    }

    if (ch === '<' && opts.links) {
      const match = AUTOLINK_RE.exec(src.slice(i, end));
      if (match) {
        nodes.push({
          type: 'link',
          href: match[1],
          title: null,
          children: [{ type: 'text', value: match[1] }],
        });
        i += match[0].length;
        continue;
      }
      text('<');
      i += 1;
      continue;
    }

    if (ch === '[' && opts.links) {
      const link = matchLink(src, i, end);
      if (link) {
        const inner = parseRange(src, i + 1, link.textEnd, { links: false }, null);
        nodes.push({ type: 'link', href: link.href, title: link.title, children: inner.nodes });
        i = link.end;
        continue;
      }
      text('[');
      i += 1;
      continue;
    }

    const delim = delimiterAt(src, i, end);
    if (delim !== null) {
      const after = i + delim.length;
      if (after < end && !WHITESPACE.has(src[after])) {
        const inner = parseRange(src, after, end, opts, delim);
        if (inner.closed) {
          nodes.push({ type: DELIMITER_TYPES[delim], children: inner.nodes });
          i = inner.pos;
          continue;
        }
      }
      text(delim);
      i = after;
      continue;
    }

    text(ch);
    i += 1;
  }

  return { nodes, pos: end, closed: false };
}

/**
 * Try to match `[text](dest "title")` starting at the `[` at index `start`.
 * Returns { textEnd, href, title, end } or null.
 */
function matchLink(src, start, end) {
  let depth = 1;
  let k = start + 1;
  while (k < end) {
    const c = src[k];
    if (c === '\\') {
      k += 2;
      continue;
    }
    if (c === '`') {
      const j = runEnd(src, k, end, '`');
      const close = findBacktickRun(src, j, end, j - k);
      k = close === -1 ? j : close + (j - k);
      continue;
    }
    if (c === '[') depth++;
    if (c === ']') {
      depth--;
      if (depth === 0) break;
    }
    k++;
  }
  if (depth !== 0 || k >= end) return null;

  const textEnd = k;
  let p = k + 1;
  if (p >= end || src[p] !== '(') return null;
  p++;
  while (p < end && src[p] === ' ') p++;
  const hrefStart = p;
  while (p < end && src[p] !== ' ' && src[p] !== ')' && src[p] !== '\n') p++;
  const href = src.slice(hrefStart, p);
  while (p < end && src[p] === ' ') p++;

  let title = null;
  if (p < end && src[p] === '"') {
    const close = src.indexOf('"', p + 1);
    if (close === -1 || close >= end) return null;
    title = src.slice(p + 1, close);
    p = close + 1;
    while (p < end && src[p] === ' ') p++;
  }
  if (p >= end || src[p] !== ')') return null;
  return { textEnd, href, title, end: p + 1 };
}

/** Merge adjacent text nodes and drop empty ones, recursively. */
function normalize(nodes) {
  const out = [];
  for (const node of nodes) {
    if (node.type === 'text') {
      if (node.value === '') continue;
      const prev = out[out.length - 1];
      if (prev && prev.type === 'text') {
        prev.value += node.value;
        continue;
      }
      out.push({ type: 'text', value: node.value });
      continue;
    }
    if (node.children) {
      out.push({ ...node, children: normalize(node.children) });
      continue;
    }
    out.push(node);
  }
  return out;
}
