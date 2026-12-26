import { LiquidError, LiquidRenderError } from './errors.js';
import { EMPTY, evaluate, evaluateFiltered, evaluateCondition, equals, kindOf, toInteger } from './expression.js';

const BREAK = Symbol('break');
const CONTINUE = Symbol('continue');
const MAX_INCLUDE_DEPTH = 10;

export function stringify(value) {
  if (value === null || value === undefined || value === EMPTY) return '';
  if (Array.isArray(value)) return value.map(stringify).join('');
  return String(value);
}

/**
 * env: { filters, loadPartial(name) -> parsed template }
 * Variables assigned with {% assign %} / {% capture %} go to the outermost
 * scope, so they stay visible after the loop or include that set them.
 */
export function renderTemplate(template, context, env) {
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

