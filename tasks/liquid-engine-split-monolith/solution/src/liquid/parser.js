import { LiquidSyntaxError } from './errors.js';
import { tokenize } from './lexer.js';
import { createCursor, parseValue, parseFilteredValue, parseSingleValue, parseCondition } from './expression.js';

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

