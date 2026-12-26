import { TemplateSyntaxError } from './errors.js';

/**
 * Single-pass lexer. Text outside tags becomes TEXT tokens; inside `{{ }}`
 * and `{% %}` the expression is split into NAME / NUMBER / STRING / OP
 * tokens. `{# ... #}` comments are dropped.
 *
 * Every token is { type, value, pos, end } where pos/end are offsets into
 * the source (end is exclusive).
 */
export const T = Object.freeze({
  TEXT: 'text',
  VAR_START: 'var_start',
  VAR_END: 'var_end',
  BLOCK_START: 'block_start',
  BLOCK_END: 'block_end',
  NAME: 'name',
  NUMBER: 'number',
  STRING: 'string',
  OP: 'op',
  EOF: 'eof',
});

const OPERATORS = ['==', '!=', '<=', '>=', '(', ')', '[', ']', '.', ',', '|', '<', '>', '+', '-', '*', '/', '%', '~', '='];
const ESCAPES = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'" };

const tok = (type, value, pos, end) => ({ type, value, pos, end });

export function tokenize(source) {
  const tokens = [];
  let pos = 0;
  while (pos < source.length) {
    const open = findTagStart(source, pos);
    if (open === -1) {
      tokens.push(tok(T.TEXT, source.slice(pos), pos, source.length));
      break;
    }
    if (open > pos) tokens.push(tok(T.TEXT, source.slice(pos, open), pos, open));

    const kind = source[open + 1];
    if (kind === '#') {
      const close = source.indexOf('#}', open + 2);
      if (close === -1) throw new TemplateSyntaxError('Unclosed comment', open);
      pos = close + 2;
      continue;
    }
    const isVar = kind === '{';
    tokens.push(tok(isVar ? T.VAR_START : T.BLOCK_START, source.slice(open, open + 2), open, open + 2));
    pos = lexInside(source, open + 2, isVar, tokens, open);
  }
  tokens.push(tok(T.EOF, '', source.length, source.length));
  return tokens;
}

function findTagStart(source, from) {
  for (let i = from; i < source.length - 1; i++) {
    if (source[i] === '{' && (source[i + 1] === '{' || source[i + 1] === '%' || source[i + 1] === '#')) return i;
  }
  return -1;
}

function lexInside(source, start, isVar, tokens, openPos) {
  const closer = isVar ? '}}' : '%}';
  let pos = start;
  while (pos < source.length) {
    const ch = source[pos];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      pos++;
      continue;
    }
    if (source.startsWith(closer, pos)) {
      tokens.push(tok(isVar ? T.VAR_END : T.BLOCK_END, closer, pos, pos + 2));
      return pos + 2;
    }
    if (ch >= '0' && ch <= '9') {
      pos = lexNumber(source, pos, tokens);
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(pos));
      tokens.push(tok(T.NAME, m[0], pos, pos + m[0].length));
      pos += m[0].length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      pos = lexString(source, pos, tokens);
      continue;
    }
    const op = OPERATORS.find((o) => source.startsWith(o, pos));
    if (op) {
      tokens.push(tok(T.OP, op, pos, pos + op.length));
      pos += op.length;
      continue;
    }
    throw new TemplateSyntaxError(`Unexpected character "${ch}"`, pos);
  }
  throw new TemplateSyntaxError(isVar ? 'Unclosed variable tag' : 'Unclosed block tag', openPos);
}

function lexNumber(source, start, tokens) {
  let pos = start;
  while (pos < source.length && source[pos] >= '0' && source[pos] <= '9') pos++;
  if (source[pos] === '.' && source[pos + 1] >= '0' && source[pos + 1] <= '9') {
    pos++;
    while (pos < source.length && source[pos] >= '0' && source[pos] <= '9') pos++;
  }
  tokens.push(tok(T.NUMBER, Number(source.slice(start, pos)), start, pos));
  return pos;
}

function lexString(source, start, tokens) {
  const quote = source[start];
  let pos = start + 1;
  let value = '';
  while (pos < source.length) {
    const ch = source[pos];
    if (ch === quote) {
      tokens.push(tok(T.STRING, value, start, pos + 1));
      return pos + 1;
    }
    if (ch === '\\' && pos + 1 < source.length) {
      const next = source[pos + 1];
      value += Object.hasOwn(ESCAPES, next) ? ESCAPES[next] : '\\' + next;
      pos += 2;
      continue;
    }
    value += ch;
    pos++;
  }
  throw new TemplateSyntaxError('Unterminated string', start);
}

/** Human readable token description for error messages. */
export function describeToken(token) {
  switch (token.type) {
    case T.EOF:
      return 'end of template';
    case T.TEXT:
      return 'text';
    case T.STRING:
      return 'string';
    case T.NUMBER:
      return `number ${token.value}`;
    case T.NAME:
      return `name "${token.value}"`;
    default:
      return `"${token.value}"`;
  }
}
