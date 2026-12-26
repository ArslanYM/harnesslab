// Filter expressions for `--where`.
//
//   or         := and ( OR and )*
//   and        := not ( AND not )*
//   not        := NOT not | primary
//   primary    := '(' or ')' | comparison
//   comparison := operand op operand
//               | operand (CONTAINS | STARTSWITH) operand
//               | operand IN '(' literal ( ',' literal )* ')'
//               | operand IS [NOT] EMPTY
//   operand    := field | literal
//
// Keywords are case-insensitive. Fields are identifiers or `backtick quoted` names.

export class FilterSyntaxError extends Error {
  constructor(what, position) {
    super(`${what} at position ${position}`);
    this.name = 'FilterSyntaxError';
    this.position = position;
  }
}

const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is', 'empty', 'contains', 'startswith']);
const OPERATORS = [
  ['<=', '<='],
  ['>=', '>='],
  ['!=', '!='],
  ['<>', '!='],
  ['==', '='],
  ['=', '='],
  ['<', '<'],
  ['>', '>'],
];
const NUMBER = /-?\d+(?:\.\d+)?/y;
const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const start = i;
    if (ch === '(' || ch === ')' || ch === ',') {
      tokens.push({ type: ch === '(' ? 'lparen' : ch === ')' ? 'rparen' : 'comma', pos: start, text: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let value = '';
      i++;
      for (;;) {
        if (i >= src.length) throw new FilterSyntaxError('Unterminated string', start);
        const c = src[i];
        if (c === '\\') {
          if (i + 1 >= src.length) throw new FilterSyntaxError('Unterminated string', start);
          value += src[i + 1];
          i += 2;
        } else if (c === ch) {
          i++;
          break;
        } else {
          value += c;
          i++;
        }
      }
      tokens.push({ type: 'literal', value, pos: start, text: src.slice(start, i) });
      continue;
    }
    if (ch === '`') {
      const end = src.indexOf('`', i + 1);
      if (end === -1) throw new FilterSyntaxError('Unterminated field name', start);
      const name = src.slice(i + 1, end);
      if (name === '') throw new FilterSyntaxError('Empty field name', start);
      i = end + 1;
      tokens.push({ type: 'field', value: name, pos: start, text: src.slice(start, i) });
      continue;
    }
    NUMBER.lastIndex = i;
    const num = NUMBER.exec(src);
    if (num) {
      i += num[0].length;
      tokens.push({ type: 'literal', value: num[0], pos: start, text: num[0] });
      continue;
    }
    IDENT.lastIndex = i;
    const word = IDENT.exec(src);
    if (word) {
      i += word[0].length;
      const lower = word[0].toLowerCase();
      if (KEYWORDS.has(lower)) tokens.push({ type: 'kw', value: lower, pos: start, text: word[0] });
      else tokens.push({ type: 'field', value: word[0], pos: start, text: word[0] });
      continue;
    }
    const op = OPERATORS.find(([text]) => src.startsWith(text, i));
    if (op) {
      i += op[0].length;
      tokens.push({ type: 'op', value: op[1], pos: start, text: op[0] });
      continue;
    }
    throw new FilterSyntaxError(`Unexpected character "${ch}"`, start);
  }
  tokens.push({ type: 'eof', pos: src.length, text: '' });
  return tokens;
}

function parse(src) {
  const tokens = tokenize(src);
  let k = 0;
  const peek = () => tokens[k];
  const fail = tok => {
    if (tok.type === 'eof') throw new FilterSyntaxError('Unexpected end of expression', tok.pos);
    throw new FilterSyntaxError(`Unexpected token "${tok.text}"`, tok.pos);
  };
  const isKw = (tok, word) => tok.type === 'kw' && tok.value === word;
  const expect = type => {
    const tok = tokens[k];
    if (tok.type !== type) fail(tok);
    k++;
    return tok;
  };

  function parseOr() {
    let node = parseAnd();
    while (isKw(peek(), 'or')) {
      k++;
      node = { type: 'or', left: node, right: parseAnd() };
    }
    return node;
  }
  function parseAnd() {
    let node = parseNot();
    while (isKw(peek(), 'and')) {
      k++;
      node = { type: 'and', left: node, right: parseNot() };
    }
    return node;
  }
  function parseNot() {
    if (isKw(peek(), 'not')) {
      k++;
      return { type: 'not', expr: parseNot() };
    }
    if (peek().type === 'lparen') {
      k++;
      const inner = parseOr();
      expect('rparen');
      return inner;
    }
    return parseComparison();
  }
  function parseOperand() {
    const tok = peek();
    if (tok.type === 'field') {
      k++;
      return { type: 'field', name: tok.value };
    }
    if (tok.type === 'literal') {
      k++;
      return { type: 'literal', value: tok.value };
    }
    return fail(tok);
  }
  function parseComparison() {
    const left = parseOperand();
    const tok = peek();
    if (tok.type === 'op') {
      k++;
      return { type: 'cmp', op: tok.value, left, right: parseOperand() };
    }
    if (isKw(tok, 'contains') || isKw(tok, 'startswith')) {
      k++;
      return { type: 'cmp', op: tok.value, left, right: parseOperand() };
    }
    if (isKw(tok, 'in')) {
      k++;
      expect('lparen');
      const values = [expect('literal').value];
      while (peek().type === 'comma') {
        k++;
        values.push(expect('literal').value);
      }
      expect('rparen');
      return { type: 'in', left, values };
    }
    if (isKw(tok, 'is')) {
      k++;
      let negate = false;
      if (isKw(peek(), 'not')) {
        k++;
        negate = true;
      }
      if (!isKw(peek(), 'empty')) fail(peek());
      k++;
      return { type: 'empty', negate, operand: left };
    }
    return fail(tok);
  }

  const ast = parseOr();
  if (peek().type !== 'eof') fail(peek());
  return ast;
}

// ── evaluation ───────────────────────────────────────────────────────────────

const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

function isEmpty(v) {
  return v === undefined || v === null || String(v).trim() === '';
}

function asNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v).trim();
  return NUMERIC.test(t) ? Number(t) : null;
}

function asText(v) {
  return String(v).trim().toLowerCase();
}

function equals(a, b) {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b);
  const na = asNumber(a);
  const nb = asNumber(b);
  if (na !== null && nb !== null) return na === nb;
  return asText(a) === asText(b);
}

function order(a, b) {
  const na = asNumber(a);
  const nb = asNumber(b);
  if (na !== null && nb !== null) return na < nb ? -1 : na > nb ? 1 : 0;
  const ta = asText(a);
  const tb = asText(b);
  return ta < tb ? -1 : ta > tb ? 1 : 0;
}

function compare(op, a, b) {
  switch (op) {
    case '=':
      return equals(a, b);
    case '!=':
      return !equals(a, b);
    case 'contains':
      return !isEmpty(a) && !isEmpty(b) && asText(a).includes(asText(b));
    case 'startswith':
      return !isEmpty(a) && !isEmpty(b) && asText(a).startsWith(asText(b));
    default: {
      if (isEmpty(a) || isEmpty(b)) return false;
      const c = order(a, b);
      return op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0;
    }
  }
}

function evaluate(node, record) {
  const value = operand =>
    operand.type === 'field' ? (Object.hasOwn(record, operand.name) ? record[operand.name] : undefined) : operand.value;
  switch (node.type) {
    case 'or':
      return evaluate(node.left, record) || evaluate(node.right, record);
    case 'and':
      return evaluate(node.left, record) && evaluate(node.right, record);
    case 'not':
      return !evaluate(node.expr, record);
    case 'cmp':
      return compare(node.op, value(node.left), value(node.right));
    case 'in': {
      const left = value(node.left);
      return node.values.some(v => equals(left, v));
    }
    case 'empty':
      return isEmpty(value(node.operand)) !== node.negate;
    default:
      throw new Error(`Unknown node ${node.type}`);
  }
}

function collectFields(node, out) {
  switch (node.type) {
    case 'or':
    case 'and':
      collectFields(node.left, out);
      collectFields(node.right, out);
      break;
    case 'not':
      collectFields(node.expr, out);
      break;
    case 'cmp':
      collectFields(node.left, out);
      collectFields(node.right, out);
      break;
    case 'in':
      collectFields(node.left, out);
      break;
    case 'empty':
      collectFields(node.operand, out);
      break;
    case 'field':
      if (!out.includes(node.name)) out.push(node.name);
      break;
    default:
      break;
  }
  return out;
}

/** Compile a filter expression into a predicate `(record) => boolean`. */
export function compileFilter(expression) {
  const ast = parse(String(expression));
  return record => evaluate(ast, record ?? {});
}

/** The distinct field names an expression refers to, in order of first appearance. */
export function fieldsOf(expression) {
  return collectFields(parse(String(expression)), []);
}
