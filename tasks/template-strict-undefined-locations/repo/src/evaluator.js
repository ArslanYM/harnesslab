import { TemplateRuntimeError } from './errors.js';

/**
 * Expression evaluator.
 *
 * Lookups are lenient: an unknown variable, a missing property, or a property
 * read on null/undefined all evaluate to undefined (which renders as '').
 *
 * @param node  expression AST from parser.js
 * @param frame runtime Frame (see runtime.js) used to resolve names
 * @param env   { filters }
 */
export function evaluate(node, frame, env) {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'Name':
      return frame.resolve(node.name);
    case 'List':
      return node.items.map((item) => evaluate(item, frame, env));
    case 'Getattr':
      return getMember(evaluate(node.object, frame, env), node.attr);
    case 'Getitem':
      return getMember(evaluate(node.object, frame, env), evaluate(node.key, frame, env));
    case 'Filter':
      return applyFilter(node, frame, env);
    case 'Unary': {
      const value = evaluate(node.operand, frame, env);
      if (typeof value !== 'number') {
        throw new TemplateRuntimeError(`Unsupported operand type for unary -: ${typeName(value)}`);
      }
      return -value;
    }
    case 'Not':
      return !isTruthy(evaluate(node.operand, frame, env));
    case 'Logical': {
      const left = evaluate(node.left, frame, env);
      if (node.op === 'and') return isTruthy(left) ? evaluate(node.right, frame, env) : left;
      return isTruthy(left) ? left : evaluate(node.right, frame, env);
    }
    case 'Binary':
      return binary(node.op, evaluate(node.left, frame, env), evaluate(node.right, frame, env));
    default:
      throw new TemplateRuntimeError(`Unknown expression type "${node.type}"`);
  }
}

/** Own properties only, so templates cannot reach prototypes. */
export function getMember(object, key) {
  if (object === null || object === undefined) return undefined;
  if (typeof key !== 'string' && typeof key !== 'number') return undefined;
  const name = String(key);
  return Object.hasOwn(Object(object), name) ? object[name] : undefined;
}

function applyFilter(node, frame, env) {
  const fn = Object.hasOwn(env.filters, node.name) ? env.filters[node.name] : undefined;
  if (typeof fn !== 'function') {
    throw new TemplateRuntimeError(`No filter named "${node.name}"`);
  }
  const input = evaluate(node.input, frame, env);
  const args = node.args.map((arg) => evaluate(arg, frame, env));
  return fn(input, ...args);
}

export function isTruthy(value) {
  if (value === false || value === null || value === undefined || value === 0 || value === '') return false;
  if (Number.isNaN(value)) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.keys(value).length > 0;
  }
  return true;
}

export function typeName(value) {
  if (value === null) return 'none';
  if (value === undefined) return 'undefined';
  if (Array.isArray(value)) return 'list';
  if (typeof value === 'object') return 'object';
  return typeof value;
}

export function toText(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(toText).join(', ');
  return String(value);
}

const isNil = (v) => v === null || v === undefined;

function binary(op, a, b) {
  switch (op) {
    case '==':
      return a === b || (isNil(a) && isNil(b));
    case '!=':
      return !(a === b || (isNil(a) && isNil(b)));
    case '~':
      return toText(a) + toText(b);
    case 'in':
      if (Array.isArray(b)) return b.includes(a);
      if (typeof b === 'string') return b.includes(toText(a));
      if (b !== null && typeof b === 'object') return typeof a === 'string' && Object.hasOwn(b, a);
      throw new TemplateRuntimeError(`Cannot test membership in ${typeName(b)}`);
    case '<':
    case '>':
    case '<=':
    case '>=': {
      const ok = (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string');
      if (!ok) throw new TemplateRuntimeError(`Cannot compare ${typeName(a)} and ${typeName(b)}`);
      if (op === '<') return a < b;
      if (op === '>') return a > b;
      if (op === '<=') return a <= b;
      return a >= b;
    }
    case '+':
      if (typeof a === 'number' && typeof b === 'number') return a + b;
      if (typeof a === 'string' && typeof b === 'string') return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return a.concat(b);
      throw new TemplateRuntimeError(`Unsupported operand types for +: ${typeName(a)} and ${typeName(b)}`);
    default: {
      if (typeof a !== 'number' || typeof b !== 'number') {
        throw new TemplateRuntimeError(`Unsupported operand types for ${op}: ${typeName(a)} and ${typeName(b)}`);
      }
      if (op === '-') return a - b;
      if (op === '*') return a * b;
      if (b === 0) throw new TemplateRuntimeError('Division by zero');
      return op === '/' ? a / b : a % b;
    }
  }
}
