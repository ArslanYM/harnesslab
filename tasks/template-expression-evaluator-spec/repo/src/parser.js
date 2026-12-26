import { TemplateSyntaxError } from './errors.js';
import { tokenize, splitTag } from './lexer.js';
import { parseExpression } from './expression.js';

/**
 * Template parser. Produces a tree of nodes:
 *
 *   { type: 'text', value }
 *   { type: 'output', expr }
 *   { type: 'if', branches: [{ test, body }], otherwise: body | null }
 *   { type: 'for', key, value, iterable, body, otherwise: body | null }
 *   { type: 'set', name, expr }
 *
 * `expr`, `test` and `iterable` are expression ASTs returned by
 * parseExpression(); this module never looks inside them.
 */

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED = new Set(['true', 'false', 'null', 'and', 'or', 'not', 'in', 'loop']);

export function parseTemplate(source) {
  const tokens = tokenize(source);
  const state = { tokens, index: 0, source };
  const body = parseBody(state, []);
  return { type: 'template', body };
}

/**
 * Parse nodes until one of `stopAt` tag names is reached. Returns the body;
 * the stopping tag (if any) is left in state.stop.
 */
function parseBody(state, stopAt) {
  const body = [];
  state.stop = null;
  while (state.index < state.tokens.length) {
    const token = state.tokens[state.index++];
    if (token.type === 'text') {
      body.push({ type: 'text', value: token.value });
      continue;
    }
    if (token.type === 'output') {
      body.push({ type: 'output', expr: parseExpression(token.source, token.pos) });
      continue;
    }
    const tag = splitTag(token);
    if (stopAt.includes(tag.name)) {
      state.stop = tag;
      return body;
    }
    body.push(parseTag(state, tag));
  }
  if (stopAt.length > 0) {
    throw new TemplateSyntaxError(
      `Unexpected end of template, expected ${stopAt.map((s) => `"${s}"`).join(' or ')}`,
      state.source.length,
    );
  }
  return body;
}

function parseTag(state, tag) {
  switch (tag.name) {
    case 'if':
      return parseIf(state, tag);
    case 'for':
      return parseFor(state, tag);
    case 'set':
      return parseSet(tag);
    case 'elif':
    case 'else':
    case 'endif':
    case 'endfor':
      throw new TemplateSyntaxError(`Unexpected "${tag.name}"`, tag.namePos);
    default:
      throw new TemplateSyntaxError(`Unknown tag "${tag.name}"`, tag.namePos);
  }
}

function requireExpression(tag) {
  if (tag.rest.trim() === '') {
    throw new TemplateSyntaxError(`"${tag.name}" requires an expression`, tag.namePos);
  }
  return parseExpression(tag.rest, tag.restPos);
}

function requireNoArgs(tag) {
  if (tag.rest.trim() !== '') {
    throw new TemplateSyntaxError(`"${tag.name}" takes no arguments`, tag.restPos);
  }
}

function parseIf(state, tag) {
  const branches = [];
  let test = requireExpression(tag);
  let otherwise = null;

  for (;;) {
    const body = parseBody(state, ['elif', 'else', 'endif']);
    branches.push({ test, body });
    const stop = state.stop;
    if (stop.name === 'elif') {
      test = requireExpression(stop);
      continue;
    }
    if (stop.name === 'else') {
      requireNoArgs(stop);
      otherwise = parseBody(state, ['endif']);
      requireNoArgs(state.stop);
    } else {
      requireNoArgs(stop);
    }
    break;
  }
  return { type: 'if', branches, otherwise };
}

/**
 * {% for item in items %}  or  {% for key, value in mapping %}
 */
function parseFor(state, tag) {
  const m = /^([^\s,]+)\s*(?:,\s*([^\s,]+)\s*)?\s+in(?=\s)/.exec(tag.rest);
  if (!m) {
    throw new TemplateSyntaxError('Expected "for <name> in <expression>"', tag.restPos);
  }
  const names = m[2] === undefined ? [m[1]] : [m[1], m[2]];
  for (const name of names) {
    if (!IDENT.test(name) || RESERVED.has(name)) {
      const at = tag.restPos + tag.rest.indexOf(name);
      throw new TemplateSyntaxError(`Invalid loop variable "${name}"`, at);
    }
  }
  const exprSource = tag.rest.slice(m[0].length);
  const lead = exprSource.length - exprSource.trimStart().length;
  if (exprSource.trim() === '') {
    throw new TemplateSyntaxError('"for" requires an expression after "in"', tag.restPos + m[0].length);
  }
  const iterable = parseExpression(exprSource.slice(lead), tag.restPos + m[0].length + lead);

  const body = parseBody(state, ['else', 'endfor']);
  let otherwise = null;
  if (state.stop.name === 'else') {
    requireNoArgs(state.stop);
    otherwise = parseBody(state, ['endfor']);
  }
  requireNoArgs(state.stop);

  return {
    type: 'for',
    key: names.length === 2 ? names[0] : null,
    value: names.length === 2 ? names[1] : names[0],
    iterable,
    body,
    otherwise,
  };
}

/**
 * {% set name = expression %}
 */
function parseSet(tag) {
  const m = /^([A-Za-z_$][A-Za-z0-9_$]*)\s*=(?!=)\s*/.exec(tag.rest);
  if (!m) {
    throw new TemplateSyntaxError('Expected "set <name> = <expression>"', tag.restPos);
  }
  if (RESERVED.has(m[1])) {
    throw new TemplateSyntaxError(`Cannot assign to "${m[1]}"`, tag.restPos);
  }
  const exprSource = tag.rest.slice(m[0].length);
  if (exprSource.trim() === '') {
    throw new TemplateSyntaxError('"set" requires an expression', tag.restPos + m[0].length);
  }
  return {
    type: 'set',
    name: m[1],
    expr: parseExpression(exprSource, tag.restPos + m[0].length),
  };
}
