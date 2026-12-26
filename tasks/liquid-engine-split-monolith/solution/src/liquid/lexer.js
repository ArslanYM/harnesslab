import { LiquidSyntaxError } from './errors.js';

/** Index just past the closing quote of the string starting at `start`, or -1. */
export function readQuoted(text, start) {
  const end = text.indexOf(text[start], start + 1);
  return end === -1 ? -1 : end + 1;
}

function nextDelimiter(source, from) {
  const a = source.indexOf('{{', from);
  const b = source.indexOf('{%', from);
  if (a === -1) return b;
  if (b === -1) return a;
  return Math.min(a, b);
}

function findClose(source, from, closer) {
  let i = from;
  while (i < source.length - 1) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      i = readQuoted(source, i);
      if (i === -1) return -1;
      continue;
    }
    if (ch === closer[0] && source[i + 1] === closer[1]) return i;
    i++;
  }
  return -1;
}

function pushText(tokens, value, start) {
  if (value === '') return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text' && last.end === start) {
    last.value += value;
    last.end = start + value.length;
    return;
  }
  tokens.push({ type: 'text', value, start, end: start + value.length });
}

const RAW_END = /\{%-?\s*endraw\s*(-?)%\}/g;

/**
 * Split a template into tokens:
 *   { type: 'text', value, start, end }
 *   { type: 'output', markup, markupStart, start, end }
 *   { type: 'tag', name, args, argsStart, start, end }
 * `{% raw %}...{% endraw %}` becomes plain text. `{{-`, `{%-` trim the
 * whitespace before a tag, `-}}`, `-%}` the whitespace after it.
 */
export function tokenize(source) {
  const tokens = [];
  let pos = 0;
  let trimNext = false;

  while (pos < source.length) {
    const open = nextDelimiter(source, pos);
    let text = source.slice(pos, open === -1 ? source.length : open);
    let start = pos;
    if (trimNext) {
      const trimmed = text.replace(/^\s+/, '');
      start += text.length - trimmed.length;
      text = trimmed;
      trimNext = false;
    }
    if (open === -1) {
      pushText(tokens, text, start);
      break;
    }

    const isOutput = source[open + 1] === '{';
    let inner = open + 2;
    if (source[inner] === '-') {
      text = text.replace(/\s+$/, '');
      inner++;
    }
    pushText(tokens, text, start);

    const close = findClose(source, inner, isOutput ? '}}' : '%}');
    if (close === -1) {
      throw new LiquidSyntaxError(isOutput ? 'Unclosed output "{{"' : 'Unclosed tag "{%"', source, open);
    }
    let innerEnd = close;
    if (close - 1 >= inner && source[close - 1] === '-') {
      innerEnd = close - 1;
      trimNext = true;
    }
    const end = close + 2;
    const markup = source.slice(inner, innerEnd);
    pos = end;

    if (isOutput) {
      tokens.push({ type: 'output', markup, markupStart: inner, start: open, end });
      continue;
    }

    const m = /^\s*([A-Za-z_]\w*)\s*/.exec(markup);
    if (!m) throw new LiquidSyntaxError('Missing tag name', source, open);
    const name = m[1];

    if (name === 'raw') {
      RAW_END.lastIndex = pos;
      const r = RAW_END.exec(source);
      if (!r) throw new LiquidSyntaxError('Unclosed block "raw"', source, open);
      pushText(tokens, source.slice(pos, r.index), pos);
      pos = r.index + r[0].length;
      trimNext = r[1] === '-';
      continue;
    }

    tokens.push({
      type: 'tag',
      name,
      args: markup.slice(m[0].length).trimEnd(),
      argsStart: inner + m[0].length,
      start: open,
      end,
    });
  }
  return tokens;
}

