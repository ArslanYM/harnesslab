import { standardFilters } from './filters.js';
import { createMemoryLoader } from './loader.js';

// ============================================================== errors

function lineColumn(source, offset) {
  const end = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  let column = 1;
  for (let i = 0; i < end; i++) {
    if (source[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

export class LiquidError extends Error {
  constructor(reason, source, offset) {
    const { line, column } = lineColumn(source, offset);
    super(`${reason} (line ${line}, column ${column})`);
    this.name = 'LiquidError';
    this.reason = reason;
    this.offset = offset;
    this.line = line;
    this.column = column;
  }
}

export class LiquidSyntaxError extends LiquidError {
  constructor(reason, source, offset) {
    super(reason, source, offset);
    this.name = 'LiquidSyntaxError';
  }
}

export class LiquidRenderError extends LiquidError {
  constructor(reason, source, offset) {
    super(reason, source, offset);
    this.name = 'LiquidRenderError';
  }
}

// =============================================================== lexer

/** Index just past the closing quote of the string starting at `start`, or -1. */
function readQuoted(text, start) {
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

// ========================================================== expressions

const OPERATORS = ['==', '!=', '<>', '<=', '>=', '<', '>'];
const PUNCT = ['..', '.', '[', ']', '|', ':', ',', '(', ')'];

function tokenizeMarkup(markup, offset, source) {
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

function createCursor(markup, offset, source) {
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

function parseValue(cursor) {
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

function parseFilteredValue(markup, offset, source) {
  const cursor = createCursor(markup, offset, source);
  const node = parseFiltersInto(cursor, parseValue(cursor));
  cursor.expectEnd();
  return node;
}

function parseSingleValue(markup, offset, source) {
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
function parseCondition(markup, offset, source) {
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

const EMPTY = Symbol('empty');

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

function toInteger(value) {
  const n = Math.trunc(Number(value));
  return Number.isNaN(n) ? 0 : n;
}

function evaluate(node, ctx) {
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

function evaluateFiltered(node, ctx) {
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

function isTruthy(value) {
  return value !== false && value !== null && value !== undefined;
}

function isEmptyValue(value) {
  if (value === '' || (Array.isArray(value) && value.length === 0)) return true;
  if (value instanceof Map) return value.size === 0;
  return value !== null && typeof value === 'object' && Object.keys(value).length === 0;
}

function kindOf(value) {
  if (value === null || value === undefined) return 'nil';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function equals(a, b) {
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

function evaluateCondition(node, ctx) {
  if (node.type === 'logical') {
    const left = evaluateCondition(node.left, ctx);
    if (node.op === 'and') return left && evaluateCondition(node.right, ctx);
    return left || evaluateCondition(node.right, ctx);
  }
  const left = evaluate(node.left, ctx);
  if (node.op === null) return left !== EMPTY && isTruthy(left);
  return compare(node, left, evaluate(node.right, ctx), ctx);
}

// ============================================================== parser

let templateCounter = 0;

const IDENT = /^[A-Za-z_][\w-]*/;

/** Parse a template into { id, source, body }. Ids increase with every parse. */
export function parse(source) {
  const state = { tokens: tokenize(source), index: 0, source };
  const { body } = parseNodes(state, [], null);
  templateCounter++;
  return { id: templateCounter, source, body };
}

function parseNodes(state, stops, opener) {
  const body = [];
  while (state.index < state.tokens.length) {
    const token = state.tokens[state.index++];
    if (token.type === 'text') {
      body.push({ type: 'text', value: token.value });
    } else if (token.type === 'output') {
      body.push({ type: 'output', expr: parseFilteredValue(token.markup, token.markupStart, state.source), start: token.start });
    } else if (stops.includes(token.name)) {
      return { body, stop: token };
    } else {
      const node = parseTag(state, token);
      if (node) body.push(node);
    }
  }
  if (opener) {
    throw new LiquidSyntaxError(`Unclosed block "${opener.name}"`, state.source, opener.start);
  }
  return { body, stop: null };
}

const INNER_TAGS = new Set(['elsif', 'else', 'when', 'endif', 'endunless', 'endcase', 'endfor', 'endcapture', 'endcomment']);

function parseTag(state, token) {
  const { source } = state;
  switch (token.name) {
    case 'if':
      return parseIf(state, token);
    case 'unless': {
      const cond = parseCondition(token.args, token.argsStart, source);
      const first = parseNodes(state, ['else', 'endunless'], token);
      const elseBody = first.stop.name === 'else' ? parseNodes(state, ['endunless'], token).body : null;
      return { type: 'unless', cond, body: first.body, elseBody, start: token.start };
    }
    case 'case':
      return parseCase(state, token);
    case 'for':
      return parseFor(state, token);
    case 'break':
    case 'continue':
      return { type: token.name, start: token.start };
    case 'assign': {
      const m = /^([A-Za-z_][\w-]*)\s*=\s*/.exec(token.args);
      if (!m) throw new LiquidSyntaxError('Invalid assign syntax', source, token.argsStart);
      const expr = parseFilteredValue(token.args.slice(m[0].length), token.argsStart + m[0].length, source);
      return { type: 'assign', name: m[1], expr, start: token.start };
    }
    case 'capture': {
      if (!/^[A-Za-z_][\w-]*$/.test(token.args)) {
        throw new LiquidSyntaxError('Invalid capture syntax', source, token.argsStart);
      }
      const { body } = parseNodes(state, ['endcapture'], token);
      return { type: 'capture', name: token.args, body, start: token.start };
    }
    case 'comment':
      while (state.index < state.tokens.length) {
        const t = state.tokens[state.index++];
        if (t.type === 'tag' && t.name === 'endcomment') return null;
      }
      throw new LiquidSyntaxError('Unclosed block "comment"', source, token.start);
    case 'include':
      return { type: 'include', name: parseSingleValue(token.args, token.argsStart, source), start: token.start };
    default:
      if (INNER_TAGS.has(token.name)) {
        throw new LiquidSyntaxError(`Unexpected tag "${token.name}"`, source, token.start);
      }
      throw new LiquidSyntaxError(`Unknown tag "${token.name}"`, source, token.start);
  }
}

function parseIf(state, token) {
  const branches = [];
  let cond = parseCondition(token.args, token.argsStart, state.source);
  let elseBody = null;
  for (;;) {
    const { body, stop } = parseNodes(state, ['elsif', 'else', 'endif'], token);
    branches.push({ cond, body });
    if (stop.name === 'elsif') {
      cond = parseCondition(stop.args, stop.argsStart, state.source);
      continue;
    }
    if (stop.name === 'else') elseBody = parseNodes(state, ['endif'], token).body;
    break;
  }
  return { type: 'if', branches, elseBody, start: token.start };
}

function parseCase(state, token) {
  const subject = parseSingleValue(token.args, token.argsStart, state.source);
  const whens = [];
  let elseBody = null;
  let { stop } = parseNodes(state, ['when', 'else', 'endcase'], token);
  while (stop.name === 'when') {
    const cursor = createCursor(stop.args, stop.argsStart, state.source);
    const values = [parseValue(cursor)];
    while (cursor.is('punct', ',') || cursor.is('ident', 'or')) {
      cursor.next();
      values.push(parseValue(cursor));
    }
    cursor.expectEnd();
    const next = parseNodes(state, ['when', 'else', 'endcase'], token);
    whens.push({ values, body: next.body });
    stop = next.stop;
  }
  if (stop.name === 'else') elseBody = parseNodes(state, ['endcase'], token).body;
  return { type: 'case', subject, whens, elseBody, start: token.start };
}

/** {% for item in collection [limit: n] [offset: n] [reversed] %} */
function parseFor(state, token) {
  const m = /^([A-Za-z_][\w-]*)\s+in\s+/.exec(token.args);
  if (!m) throw new LiquidSyntaxError('Invalid for loop syntax', state.source, token.argsStart);
  const cursor = createCursor(token.args.slice(m[0].length), token.argsStart + m[0].length, state.source);
  const collection = parseValue(cursor);
  let limit = null;
  let offset = null;
  let reversed = false;
  while (!cursor.is('end')) {
    const param = cursor.expect('ident');
    if (param.value === 'reversed') {
      reversed = true;
    } else if (param.value === 'limit' || param.value === 'offset') {
      cursor.expect('punct', ':');
      if (param.value === 'limit') limit = parseValue(cursor);
      else offset = parseValue(cursor);
    } else {
      cursor.fail(param);
    }
  }
  const first = parseNodes(state, ['else', 'endfor'], token);
  const elseBody = first.stop.name === 'else' ? parseNodes(state, ['endfor'], token).body : null;
  return { type: 'for', variable: m[1], collection, limit, offset, reversed, body: first.body, elseBody, start: token.start };
}

// ============================================================== render

const BREAK = Symbol('break');
const CONTINUE = Symbol('continue');
const MAX_INCLUDE_DEPTH = 10;

function stringify(value) {
  if (value === null || value === undefined || value === EMPTY) return '';
  if (Array.isArray(value)) return value.map(stringify).join('');
  return String(value);
}

/**
 * env: { filters, loadPartial(name) -> parsed template }
 * Variables assigned with {% assign %} / {% capture %} go to the outermost
 * scope, so they stay visible after the loop or include that set them.
 */
function renderTemplate(template, context, env) {
  const ctx = {
    scopes: [{ ...context }],
    filters: env.filters,
    loadPartial: env.loadPartial,
    source: template.source,
    depth: 0,
    out: [],
  };
  try {
    renderNodes(template.body, ctx);
  } catch (signal) {
    if (signal !== BREAK && signal !== CONTINUE) throw signal;
  }
  return ctx.out.join('');
}

function renderNodes(nodes, ctx) {
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        ctx.out.push(node.value);
        break;
      case 'output':
        ctx.out.push(stringify(evaluateFiltered(node.expr, ctx)));
        break;
      case 'if': {
        const branch = node.branches.find((b) => evaluateCondition(b.cond, ctx));
        if (branch) renderNodes(branch.body, ctx);
        else if (node.elseBody) renderNodes(node.elseBody, ctx);
        break;
      }
      case 'unless':
        if (!evaluateCondition(node.cond, ctx)) renderNodes(node.body, ctx);
        else if (node.elseBody) renderNodes(node.elseBody, ctx);
        break;
      case 'case': {
        const subject = evaluate(node.subject, ctx);
        const match = node.whens.find((w) => w.values.some((v) => equals(subject, evaluate(v, ctx))));
        if (match) renderNodes(match.body, ctx);
        else if (node.elseBody) renderNodes(node.elseBody, ctx);
        break;
      }
      case 'for':
        renderFor(node, ctx);
        break;
      case 'break':
        throw BREAK;
      case 'continue':
        throw CONTINUE;
      case 'assign':
        ctx.scopes[0][node.name] = evaluateFiltered(node.expr, ctx);
        break;
      case 'capture': {
        const saved = ctx.out;
        ctx.out = [];
        try {
          renderNodes(node.body, ctx);
        } finally {
          const captured = ctx.out.join('');
          ctx.out = saved;
          ctx.scopes[0][node.name] = captured;
        }
        break;
      }
      case 'include':
        renderInclude(node, ctx);
        break;
      default:
        throw new LiquidRenderError(`Unknown node "${node.type}"`, ctx.source, node.start ?? 0);
    }
  }
}

function toItems(value, node, ctx) {
  if (value === null || value === undefined || value === EMPTY) return [];
  if (Array.isArray(value)) return [...value];
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (value instanceof Map) return [...value.entries()];
  if (typeof value === 'object') return Object.entries(value);
  throw new LiquidRenderError(`Cannot iterate over ${kindOf(value)}`, ctx.source, node.collection.offset);
}

function renderFor(node, ctx) {
  let items = toItems(evaluate(node.collection, ctx), node, ctx);
  if (node.offset) items = items.slice(Math.max(0, toInteger(evaluate(node.offset, ctx))));
  if (node.limit) items = items.slice(0, Math.max(0, toInteger(evaluate(node.limit, ctx))));
  if (node.reversed) items.reverse();
  if (items.length === 0) {
    if (node.elseBody) renderNodes(node.elseBody, ctx);
    return;
  }
  const frame = {};
  const length = items.length;
  ctx.scopes.push(frame);
  try {
    for (let i = 0; i < length; i++) {
      frame[node.variable] = items[i];
      frame.forloop = {
        index: i + 1,
        index0: i,
        rindex: length - i,
        rindex0: length - i - 1,
        first: i === 0,
        last: i === length - 1,
        length,
      };
      try {
        renderNodes(node.body, ctx);
      } catch (signal) {
        if (signal === BREAK) break;
        if (signal === CONTINUE) continue;
        throw signal;
      }
    }
  } finally {
    ctx.scopes.pop();
  }
}

function renderInclude(node, ctx) {
  const name = evaluate(node.name, ctx);
  if (typeof name !== 'string') {
    throw new LiquidRenderError('Include name must be a string', ctx.source, node.start);
  }
  if (ctx.depth >= MAX_INCLUDE_DEPTH) {
    throw new LiquidRenderError(`Include depth limit exceeded (${MAX_INCLUDE_DEPTH})`, ctx.source, node.start);
  }
  let partial;
  try {
    partial = ctx.loadPartial(name);
  } catch (error) {
    if (error instanceof LiquidError) throw error;
    throw new LiquidRenderError(`Cannot include "${name}": ${error.message}`, ctx.source, node.start);
  }
  const savedSource = ctx.source;
  ctx.source = partial.source;
  ctx.depth++;
  try {
    renderNodes(partial.body, ctx);
  } finally {
    ctx.depth--;
    ctx.source = savedSource;
  }
}

// ============================================================== engine

export class Liquid {
  constructor(options = {}) {
    this.filters = { ...standardFilters, ...(options.filters || {}) };
    this.loader = options.loader || createMemoryLoader(options.partials || {});
    this.cache = new Map();
  }

  registerFilter(name, fn) {
    if (typeof fn !== 'function') throw new TypeError(`Filter "${name}" must be a function`);
    this.filters[name] = fn;
    return this;
  }

  parse(source) {
    if (typeof source !== 'string') throw new TypeError('Template source must be a string');
    let template = this.cache.get(source);
    if (!template) {
      template = parse(source);
      this.cache.set(source, template);
    }
    return template;
  }

  render(template, context = {}) {
    return renderTemplate(template, context, {
      filters: this.filters,
      loadPartial: (name) => this.parse(this.loader.load(name)),
    });
  }

  parseAndRender(source, context = {}) {
    return this.render(this.parse(source), context);
  }
}
