import { TemplateError, TemplateSyntaxError, TemplateRuntimeError } from './errors.js';

/**
 * Expression language: tokenizer, parser and evaluator.
 *
 * parser.js calls parseExpression() for every {{ output }} and for the
 * expressions in {% if %}, {% elif %}, {% for %} and {% set %};
 * render.js calls evaluateExpression() and isTruthy().
 */

const KEYWORDS = new Set(['true', 'false', 'null', 'and', 'or', 'not']);
const PUNCTUATORS = ['==', '!=', '<=', '>=', '(', ')', '[', ']', '.', ',', '|', '<', '>', '+', '-', '*', '/', '%', '?', ':'];
const ESCAPES = { '\\': '\\', "'": "'", '"': '"', n: '\n', t: '\t' };
const COMPARISONS = new Set(['==', '!=', '<', '<=', '>', '>=']);

// ---------------------------------------------------------------- tokenizer

function tokenizeExpression(source, offset) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(ch)) {
      while (i < source.length && /[0-9]/.test(source[i])) i++;
      if (source[i] === '.' && /[0-9]/.test(source[i + 1] ?? '')) {
        i++;
        while (i < source.length && /[0-9]/.test(source[i])) i++;
      }
      const text = source.slice(start, i);
      tokens.push({ type: 'number', value: Number(text), text, pos: offset + start });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      while (i < source.length && /[A-Za-z0-9_$]/.test(source[i])) i++;
      const text = source.slice(start, i);
      tokens.push({ type: KEYWORDS.has(text) ? 'keyword' : 'ident', value: text, text, pos: offset + start });
      continue;
    }
    if (ch === '"' || ch === "'") {
      let value = '';
      i++;
      for (;;) {
        if (i >= source.length || source[i] === '\n') {
          throw new TemplateSyntaxError('Unterminated string', offset + start);
        }
        const c = source[i];
        if (c === ch) {
          i++;
          break;
        }
        if (c === '\\') {
          const next = source[i + 1];
          if (next === undefined) throw new TemplateSyntaxError('Unterminated string', offset + start);
          if (!Object.hasOwn(ESCAPES, next)) {
            throw new TemplateSyntaxError(`Invalid escape "\\${next}"`, offset + i);
          }
          value += ESCAPES[next];
          i += 2;
          continue;
        }
        value += c;
        i++;
      }
      tokens.push({ type: 'string', value, text: source.slice(start, i), pos: offset + start });
      continue;
    }
    const punct = PUNCTUATORS.find((p) => source.startsWith(p, i));
    if (punct) {
      tokens.push({ type: 'punct', value: punct, text: punct, pos: offset + start });
      i += punct.length;
      continue;
    }
    throw new TemplateSyntaxError(`Unexpected character "${ch}"`, offset + start);
  }
  tokens.push({ type: 'end', value: null, text: '', pos: offset + source.length });
  return tokens;
}

// ------------------------------------------------------------------- parser

export function parseExpression(source, offset = 0) {
  const tokens = tokenizeExpression(source, offset);
  let index = 0;

  const peek = () => tokens[index];
  const next = () => tokens[index++];
  const isPunct = (value) => peek().type === 'punct' && peek().value === value;
  const isKeyword = (value) => peek().type === 'keyword' && peek().value === value;

  function fail(token) {
    if (token.type === 'end') throw new TemplateSyntaxError('Unexpected end of expression', token.pos);
    throw new TemplateSyntaxError(`Unexpected token "${token.text}"`, token.pos);
  }

  function expect(value) {
    const token = next();
    if (token.type !== 'punct' || token.value !== value) fail(token);
    return token;
  }

  function parsePipeline() {
    let node = parseTernary();
    while (isPunct('|')) {
      next();
      const name = next();
      if (name.type !== 'ident') fail(name);
      const args = [];
      if (isPunct('(')) {
        next();
        if (isPunct(')')) {
          next();
        } else {
          for (;;) {
            args.push(parsePipeline());
            const sep = next();
            if (sep.type === 'punct' && sep.value === ')') break;
            if (sep.type !== 'punct' || sep.value !== ',') fail(sep);
          }
        }
      }
      node = { type: 'filter', name: name.value, input: node, args, pos: name.pos };
    }
    return node;
  }

  function parseTernary() {
    const test = parseOr();
    if (!isPunct('?')) return test;
    const op = next();
    const consequent = parseTernary();
    expect(':');
    const alternate = parseTernary();
    return { type: 'conditional', test, consequent, alternate, pos: op.pos };
  }

  function parseOr() {
    let left = parseAnd();
    while (isKeyword('or')) {
      const op = next();
      left = { type: 'logical', op: 'or', left, right: parseAnd(), pos: op.pos };
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (isKeyword('and')) {
      const op = next();
      left = { type: 'logical', op: 'and', left, right: parseNot(), pos: op.pos };
    }
    return left;
  }

  function parseNot() {
    if (isKeyword('not')) {
      const op = next();
      return { type: 'not', argument: parseNot(), pos: op.pos };
    }
    return parseComparison();
  }

  function parseComparison() {
    const left = parseAdditive();
    if (peek().type === 'punct' && COMPARISONS.has(peek().value)) {
      const op = next();
      const right = parseAdditive();
      if (peek().type === 'punct' && COMPARISONS.has(peek().value)) fail(peek());
      return { type: 'binary', op: op.value, left, right, pos: op.pos };
    }
    return left;
  }

  function parseAdditive() {
    let left = parseMultiplicative();
    while (isPunct('+') || isPunct('-')) {
      const op = next();
      left = { type: 'binary', op: op.value, left, right: parseMultiplicative(), pos: op.pos };
    }
    return left;
  }

  function parseMultiplicative() {
    let left = parseUnary();
    while (isPunct('*') || isPunct('/') || isPunct('%')) {
      const op = next();
      left = { type: 'binary', op: op.value, left, right: parseUnary(), pos: op.pos };
    }
    return left;
  }

  function parseUnary() {
    if (isPunct('-')) {
      const op = next();
      return { type: 'negate', argument: parseUnary(), pos: op.pos };
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let node = parsePrimary();
    for (;;) {
      if (isPunct('.')) {
        const dot = next();
        const name = next();
        if (name.type !== 'ident' && name.type !== 'keyword') fail(name);
        node = { type: 'member', object: node, property: { type: 'literal', value: name.value, pos: name.pos }, pos: dot.pos };
      } else if (isPunct('[')) {
        const open = next();
        const property = parsePipeline();
        expect(']');
        node = { type: 'member', object: node, property, computed: true, pos: open.pos };
      } else {
        return node;
      }
    }
  }

  function parsePrimary() {
    const token = next();
    switch (token.type) {
      case 'number':
      case 'string':
        return { type: 'literal', value: token.value, pos: token.pos };
      case 'ident':
        return { type: 'identifier', name: token.value, pos: token.pos };
      case 'keyword':
        if (token.value === 'true') return { type: 'literal', value: true, pos: token.pos };
        if (token.value === 'false') return { type: 'literal', value: false, pos: token.pos };
        if (token.value === 'null') return { type: 'literal', value: null, pos: token.pos };
        return fail(token);
      case 'punct':
        if (token.value === '(') {
          const inner = parsePipeline();
          expect(')');
          return inner;
        }
        return fail(token);
      default:
        return fail(token);
    }
  }

  const ast = parsePipeline();
  if (peek().type !== 'end') fail(peek());
  return ast;
}

// ---------------------------------------------------------------- evaluator

export function isTruthy(value) {
  if (value === false || value === null || value === undefined || value === '' || value === 0) return false;
  if (Number.isNaN(value)) return false;
  if (Array.isArray(value) && value.length === 0) return false;
  return true;
}

function typeName(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function concatText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function binary(node, left, right) {
  const { op } = node;
  if (op === '==') return left === right;
  if (op === '!=') return left !== right;
  if (op === '<' || op === '<=' || op === '>' || op === '>=') {
    const sameKind =
      (typeof left === 'number' && typeof right === 'number') ||
      (typeof left === 'string' && typeof right === 'string');
    if (!sameKind) {
      throw new TemplateRuntimeError(`Cannot compare ${typeName(left)} and ${typeName(right)}`, node.pos);
    }
    if (op === '<') return left < right;
    if (op === '<=') return left <= right;
    if (op === '>') return left > right;
    return left >= right;
  }
  if (op === '+' && (typeof left === 'string' || typeof right === 'string')) {
    return concatText(left) + concatText(right);
  }
  if (typeof left !== 'number' || typeof right !== 'number') {
    throw new TemplateRuntimeError(`Cannot apply "${op}" to ${typeName(left)} and ${typeName(right)}`, node.pos);
  }
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    default:
      if (right === 0) throw new TemplateRuntimeError('Division by zero', node.pos);
      return op === '/' ? left / right : left % right;
  }
}

function member(node, object, key) {
  if (object === null || object === undefined) return undefined;
  if (typeof key !== 'string' && typeof key !== 'number') {
    throw new TemplateRuntimeError(`Invalid member key of type ${typeName(key)}`, node.pos);
  }
  const name = String(key);
  return Object.hasOwn(Object(object), name) ? object[name] : undefined;
}

export function evaluateExpression(ast, scope, filters) {
  const ev = (node) => evaluateExpression(node, scope, filters);
  switch (ast.type) {
    case 'literal':
      return ast.value;
    case 'identifier':
      return Object.hasOwn(scope, ast.name) ? scope[ast.name] : undefined;
    case 'member':
      return member(ast, ev(ast.object), ev(ast.property));
    case 'negate': {
      const value = ev(ast.argument);
      if (typeof value !== 'number') {
        throw new TemplateRuntimeError(`Cannot apply "-" to ${typeName(value)}`, ast.pos);
      }
      return -value;
    }
    case 'not':
      return !isTruthy(ev(ast.argument));
    case 'binary':
      return binary(ast, ev(ast.left), ev(ast.right));
    case 'logical': {
      const left = ev(ast.left);
      if (ast.op === 'and') return isTruthy(left) ? ev(ast.right) : left;
      return isTruthy(left) ? left : ev(ast.right);
    }
    case 'conditional':
      return isTruthy(ev(ast.test)) ? ev(ast.consequent) : ev(ast.alternate);
    case 'filter': {
      const input = ev(ast.input);
      const fn = filters && Object.hasOwn(filters, ast.name) ? filters[ast.name] : undefined;
      if (typeof fn !== 'function') {
        throw new TemplateRuntimeError(`Unknown filter "${ast.name}"`, ast.pos);
      }
      const args = ast.args.map(ev);
      try {
        return fn(input, ...args);
      } catch (error) {
        if (error instanceof TemplateError) throw error;
        const wrapped = new TemplateRuntimeError(`Filter "${ast.name}" failed: ${error && error.message}`, ast.pos);
        wrapped.cause = error;
        throw wrapped;
      }
    }
    default:
      throw new TemplateRuntimeError(`Unknown expression node "${ast.type}"`, ast.pos ?? 0);
  }
}
