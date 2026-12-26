import { LiquidError, LiquidSyntaxError, LiquidRenderError } from './errors.js';
import { readQuoted } from './lexer.js';

const OPERATORS = ['==', '!=', '<>', '<=', '>=', '<', '>'];
const PUNCT = ['..', '.', '[', ']', '|', ':', ',', '(', ')'];

export function tokenizeMarkup(markup, offset, source) {
  const tokens = [];
  let i = 0;
  while (i < markup.length) {
    const ch = markup[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const at = offset + i;
    if (ch === '"' || ch === "'") {
      const end = readQuoted(markup, i);
      if (end === -1) throw new LiquidSyntaxError('Unterminated string', source, at);
      tokens.push({ type: 'string', value: markup.slice(i + 1, end - 1), raw: markup.slice(i, end), offset: at });
      i = end;
      continue;
    }
    const num = /^-?\d+(\.\d+)?/.exec(markup.slice(i));
    if (num) {
      tokens.push({ type: 'number', value: Number(num[0]), raw: num[0], offset: at });
      i += num[0].length;
      continue;
    }
    const ident = /^[A-Za-z_][\w-]*\??/.exec(markup.slice(i));
    if (ident) {
      tokens.push({ type: 'ident', value: ident[0], raw: ident[0], offset: at });
      i += ident[0].length;
      continue;
    }
    const op = OPERATORS.find((o) => markup.startsWith(o, i));
    if (op) {
      tokens.push({ type: 'op', value: op, raw: op, offset: at });
      i += op.length;
      continue;
    }
    const p = PUNCT.find((x) => markup.startsWith(x, i));
    if (p) {
      tokens.push({ type: 'punct', value: p, raw: p, offset: at });
      i += p.length;
      continue;
    }
    throw new LiquidSyntaxError(`Unexpected character "${ch}"`, source, at);
  }
  tokens.push({ type: 'end', value: null, raw: '', offset: offset + markup.length });
  return tokens;
}

export function createCursor(markup, offset, source) {
  const tokens = tokenizeMarkup(markup, offset, source);
  let index = 0;
  return {
    source,
    peek: () => tokens[index],
    next: () => tokens[index++],
    is(type, value) {
      const t = tokens[index];
      return t.type === type && (value === undefined || t.value === value);
    },
    fail(token = tokens[index]) {
      const what = token.type === 'end' ? 'end of markup' : `"${token.raw}"`;
      throw new LiquidSyntaxError(`Unexpected ${what}`, source, token.offset);
    },
    expect(type, value) {
      const t = tokens[index];
      if (t.type !== type || (value !== undefined && t.value !== value)) this.fail(t);
      index++;
      return t;
    },
    expectEnd() {
      if (tokens[index].type !== 'end') this.fail();
    },
  };
}

export function parseValue(cursor) {
  const token = cursor.next();
  switch (token.type) {
    case 'string':
    case 'number':
      return { type: 'literal', value: token.value, offset: token.offset };
    case 'punct':
      if (token.value === '(') {
        const from = parseValue(cursor);
        cursor.expect('punct', '..');
        const to = parseValue(cursor);
        cursor.expect('punct', ')');
        return { type: 'range', from, to, offset: token.offset };
      }
      return cursor.fail(token);
    case 'ident': {
      if (token.value === 'true') return { type: 'literal', value: true, offset: token.offset };
      if (token.value === 'false') return { type: 'literal', value: false, offset: token.offset };
      if (token.value === 'nil' || token.value === 'null') return { type: 'literal', value: null, offset: token.offset };
      if (token.value === 'empty') return { type: 'empty', offset: token.offset };
      const segments = [];
      for (;;) {
        if (cursor.is('punct', '.')) {
          cursor.next();
          const name = cursor.expect('ident');
          segments.push({ type: 'literal', value: name.value, offset: name.offset });
        } else if (cursor.is('punct', '[')) {
          cursor.next();
          segments.push(parseValue(cursor));
          cursor.expect('punct', ']');
        } else {
          break;
        }
      }
      return { type: 'path', root: token.value, segments, offset: token.offset };
    }
    default:
      return cursor.fail(token);
  }
}

function parseFiltersInto(cursor, value) {
  const filters = [];
  while (cursor.is('punct', '|')) {
    cursor.next();
    const name = cursor.expect('ident');
    const args = [];
    if (cursor.is('punct', ':')) {
      cursor.next();
      args.push(parseValue(cursor));
      while (cursor.is('punct', ',')) {
        cursor.next();
        args.push(parseValue(cursor));
      }
    }
    filters.push({ name: name.value, args, offset: name.offset });
  }
  return { type: 'filtered', value, filters, offset: value.offset };
}

export function parseFilteredValue(markup, offset, source) {
  const cursor = createCursor(markup, offset, source);
  const node = parseFiltersInto(cursor, parseValue(cursor));
  cursor.expectEnd();
  return node;
}

export function parseSingleValue(markup, offset, source) {
  const cursor = createCursor(markup, offset, source);
  const node = parseValue(cursor);
  cursor.expectEnd();
  return node;
}

/**
 * Conditions: comparisons joined by `and` / `or`. Like Liquid there are no
 * parentheses and operators group from the right:
 *   a or b and c  ==  a or (b and c)
 *   a and b or c  ==  a and (b or c)
 */
export function parseCondition(markup, offset, source) {
  const cursor = createCursor(markup, offset, source);
  const parts = [parseComparison(cursor)];
  const ops = [];
  while (cursor.is('ident', 'and') || cursor.is('ident', 'or')) {
    ops.push(cursor.next().value);
    parts.push(parseComparison(cursor));
  }
  cursor.expectEnd();
  let node = parts[parts.length - 1];
  for (let i = parts.length - 2; i >= 0; i--) {
    node = { type: 'logical', op: ops[i], left: parts[i], right: node, offset: parts[i].offset };
  }
  return node;
}

function parseComparison(cursor) {
  const left = parseValue(cursor);
  if (cursor.is('op') || cursor.is('ident', 'contains')) {
    const op = cursor.next();
    const right = parseValue(cursor);
    return { type: 'comparison', op: op.value, left, right, offset: op.offset };
  }
  return { type: 'comparison', op: null, left, right: null, offset: left.offset };
}

export const EMPTY = Symbol('empty');

function lookupVariable(scopes, name) {
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (Object.hasOwn(scopes[i], name)) return scopes[i][name];
  }
  return undefined;
}

function readProperty(object, key) {
  if (object === null || object === undefined) return undefined;
  if (Array.isArray(object) || typeof object === 'string') {
    if (key === 'size') return object.length;
    if (Array.isArray(object) && key === 'first') return object[0];
    if (Array.isArray(object) && key === 'last') return object[object.length - 1];
    if (typeof key === 'number' && Number.isInteger(key) && key < 0) return object[object.length + key];
  }
  if (object instanceof Map) return object.get(key);
  const name = String(key);
  if (typeof object === 'object' && name === 'size' && !Object.hasOwn(object, 'size')) {
    return Object.keys(object).length;
  }
  return Object.hasOwn(Object(object), name) ? object[name] : undefined;
}

export function toInteger(value) {
  const n = Math.trunc(Number(value));
  return Number.isNaN(n) ? 0 : n;
}

export function evaluate(node, ctx) {
  switch (node.type) {
    case 'literal':
      return node.value;
    case 'empty':
      return EMPTY;
    case 'range': {
      const from = toInteger(evaluate(node.from, ctx));
      const to = toInteger(evaluate(node.to, ctx));
      const out = [];
      for (let i = from; i <= to; i++) out.push(i);
      return out;
    }
    case 'path': {
      let value = lookupVariable(ctx.scopes, node.root);
      for (const segment of node.segments) {
        value = readProperty(value, evaluate(segment, ctx));
      }
      return value;
    }
    case 'filtered':
      return evaluateFiltered(node, ctx);
    default:
      throw new LiquidRenderError(`Unknown expression "${node.type}"`, ctx.source, node.offset);
  }
}

export function evaluateFiltered(node, ctx) {
  let value = evaluate(node.value, ctx);
  for (const filter of node.filters) {
    if (!Object.hasOwn(ctx.filters, filter.name)) {
      throw new LiquidRenderError(`Unknown filter "${filter.name}"`, ctx.source, filter.offset);
    }
    const args = filter.args.map((arg) => evaluate(arg, ctx));
    try {
      value = ctx.filters[filter.name](value, ...args);
    } catch (error) {
      if (error instanceof LiquidError) throw error;
      throw new LiquidRenderError(`Filter "${filter.name}": ${error.message}`, ctx.source, filter.offset);
    }
  }
  return value;
}

export function isTruthy(value) {
  return value !== false && value !== null && value !== undefined;
}

function isEmptyValue(value) {
  if (value === '' || (Array.isArray(value) && value.length === 0)) return true;
  if (value instanceof Map) return value.size === 0;
  return value !== null && typeof value === 'object' && Object.keys(value).length === 0;
}

export function kindOf(value) {
  if (value === null || value === undefined) return 'nil';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

export function equals(a, b) {
  if (a === EMPTY) return b !== EMPTY && isEmptyValue(b);
  if (b === EMPTY) return isEmptyValue(a);
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  return a === b;
}

function compare(node, a, b, ctx) {
  switch (node.op) {
    case '==':
      return equals(a, b);
    case '!=':
    case '<>':
      return !equals(a, b);
    case 'contains':
      if (typeof a === 'string') return b !== null && b !== undefined && a.includes(String(b));
      if (Array.isArray(a)) return a.includes(b);
      return false;
    default: {
      const ok = (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string');
      if (!ok) {
        throw new LiquidRenderError(`Cannot compare ${kindOf(a)} with ${kindOf(b)}`, ctx.source, node.offset);
      }
      if (node.op === '<') return a < b;
      if (node.op === '>') return a > b;
      if (node.op === '<=') return a <= b;
      return a >= b;
    }
  }
}

export function evaluateCondition(node, ctx) {
  if (node.type === 'logical') {
    const left = evaluateCondition(node.left, ctx);
    if (node.op === 'and') return left && evaluateCondition(node.right, ctx);
    return left || evaluateCondition(node.right, ctx);
  }
  const left = evaluate(node.left, ctx);
  if (node.op === null) return left !== EMPTY && isTruthy(left);
  return compare(node, left, evaluate(node.right, ctx), ctx);
}

