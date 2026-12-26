import { TemplateRuntimeError } from './errors.js';
import { evaluate, isTruthy, toText, typeName } from './evaluator.js';

/**
 * A chain of variable frames. Loops push a child frame; `set` writes to the
 * current frame, so a variable set inside a loop body is not visible after
 * the loop.
 */
export class Frame {
  constructor(vars = {}, parent = null) {
    this.vars = vars;
    this.parent = parent;
  }

  resolve(name) {
    return this.lookup(name).value;
  }

  /** { found, value }: found is false when no frame defines `name`. */
  lookup(name) {
    for (let frame = this; frame; frame = frame.parent) {
      if (Object.hasOwn(frame.vars, name)) return { found: true, value: frame.vars[name] };
    }
    return { found: false, value: undefined };
  }

  set(name, value) {
    this.vars[name] = value;
  }

  child(vars = {}) {
    return new Frame(vars, this);
  }
}

/**
 * @param template parsed Template node
 * @param context  plain object of variables
 * @param env      { filters, strict, source }
 */
export function renderTemplate(template, context, env) {
  const out = [];
  renderBody(template.body, new Frame({ ...context }), env, out);
  return out.join('');
}

function renderBody(body, frame, env, out) {
  for (const node of body) {
    switch (node.type) {
      case 'Text':
        out.push(node.value);
        break;
      case 'Output':
        out.push(toText(evaluate(node.expr, frame, env)));
        break;
      case 'If': {
        const branch = node.branches.find((b) => isTruthy(evaluate(b.test, frame, env)));
        if (branch) renderBody(branch.body, frame, env, out);
        else if (node.otherwise) renderBody(node.otherwise, frame, env, out);
        break;
      }
      case 'For':
        renderFor(node, frame, env, out);
        break;
      case 'Set':
        frame.set(node.name, evaluate(node.expr, frame, env));
        break;
      default:
        throw new TemplateRuntimeError(`Unknown node type "${node.type}"`);
    }
  }
}

function iterate(value, node) {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return [...value];
  if (typeof value === 'object') return Object.keys(value);
  throw new TemplateRuntimeError(`Cannot iterate over ${typeName(value)}`, node.iter.start);
}

function renderFor(node, frame, env, out) {
  const items = iterate(evaluate(node.iter, frame, env), node);
  if (items.length === 0) {
    if (node.otherwise) renderBody(node.otherwise, frame, env, out);
    return;
  }
  const length = items.length;
  items.forEach((item, index) => {
    const vars = {};
    if (node.targets.length === 1) {
      vars[node.targets[0]] = item;
    } else {
      const parts = Array.isArray(item) ? item : [item];
      node.targets.forEach((name, i) => {
        vars[name] = parts[i];
      });
    }
    vars.loop = {
      index: index + 1,
      index0: index,
      revindex: length - index,
      first: index === 0,
      last: index === length - 1,
      length,
    };
    renderBody(node.body, frame.child(vars), env, out);
  });
}
