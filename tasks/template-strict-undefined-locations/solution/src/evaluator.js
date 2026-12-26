import { TemplateRuntimeError, UndefinedError } from './errors.js';

/**
 * Expression evaluator.
 *
 * By default lookups are lenient: an unknown variable, a missing property, or
 * a property read on null/undefined all evaluate to undefined (which renders
 * as ''). With `env.strict` they throw UndefinedError instead, except inside
 * the operand of `is defined` / `is not defined` and the input of the
 * `default` filter (when that operand / input is a lookup chain).
 *
 * @param node  expression AST from parser.js
 * @param frame runtime Frame (see runtime.js) used to resolve names
 * @param env   { filters, strict, source }
 */
export function evaluate(node, frame, env) {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'Name':
    case 'Getattr':
    case 'Getitem':
      return lookupChain(node, frame, env, !env.strict);
    case 'List':
      return node.items.map((item) => evaluate(item, frame, env));
    case 'Filter':
      return applyFilter(node, frame, env);
    case 'Test': {
      const value = isChain(node.operand) ? lookupChain(node.operand, frame, env, true) : evaluate(node.operand, frame, env);
      const defined = value !== undefined;
      return node.negated ? !defined : defined;
    }
    case 'Unary': {
      const value = evaluate(node.operand, frame, env);
      if (typeof value !== 'number') {
        throw new TemplateRuntimeError(`Unsupported operand type for unary -: ${typeName(value)}`, node.pos);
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
      return binary(node, evaluate(node.left, frame, env), evaluate(node.right, frame, env));
    default:
      throw new TemplateRuntimeError(`Unknown expression type "${node.type}"`, node.start);
  }
}

function isChain(node) {
  if (node.type === 'Name') return true;
  if (node.type === 'Getattr' || node.type === 'Getitem') return isChain(node.object);
  return false;
}

const textOf = (node, env) => env.source.slice(node.start, node.end);

/**
 * Evaluate a Name / Getattr / Getitem. When `lenient` is false (strict mode)
 * missing variables and properties throw. Leniency applies to the lookups of
 * this chain only; index expressions inside [] are evaluated normally.
 */
function lookupChain(node, frame, env, lenient) {
  if (node.type === 'Name') {
    const found = frame.lookup(node.name);
    if (!found.found && !lenient) {
      throw new UndefinedError(`"${node.name}" is undefined`, node.start);
    }
    return found.value;
  }
  if (node.type !== 'Getattr' && node.type !== 'Getitem') {
    return evaluate(node, frame, env);
  }
  const object = lookupChain(node.object, frame, env, lenient);
  const key = node.type === 'Getattr' ? node.attr : evaluate(node.key, frame, env);
  if (object === null || object === undefined) {
    if (lenient) return undefined;
    const what = object === null ? 'null' : 'undefined';
    throw new UndefinedError(`"${textOf(node.object, env)}" is ${what}`, node.object.start);
  }
  if (!hasMember(object, key)) {
    if (lenient) return undefined;
    throw new UndefinedError(`"${textOf(node, env)}" is undefined`, node.start);
  }
  return object[String(key)];
}

function hasMember(object, key) {
  if (typeof key !== 'string' && typeof key !== 'number') return false;
  return Object.hasOwn(Object(object), String(key));
}

/** Own properties only, so templates cannot reach prototypes. */
export function getMember(object, key) {
  if (object === null || object === undefined) return undefined;
  return hasMember(object, key) ? object[String(key)] : undefined;
}

function applyFilter(node, frame, env) {
  const fn = Object.hasOwn(env.filters, node.name) ? env.filters[node.name] : undefined;
  if (typeof fn !== 'function') {
    throw new TemplateRuntimeError(`No filter named "${node.name}"`, node.pos);
  }
  const input =
    node.name === 'default' && isChain(node.input)
      ? lookupChain(node.input, frame, env, true)
      : evaluate(node.input, frame, env);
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

function binary(node, a, b) {
  const { op, pos } = node;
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
      throw new TemplateRuntimeError(`Cannot test membership in ${typeName(b)}`, pos);
    case '<':
    case '>':
    case '<=':
    case '>=': {
      const ok = (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string');
      if (!ok) throw new TemplateRuntimeError(`Cannot compare ${typeName(a)} and ${typeName(b)}`, pos);
      if (op === '<') return a < b;
      if (op === '>') return a > b;
      if (op === '<=') return a <= b;
      return a >= b;
    }
    case '+':
      if (typeof a === 'number' && typeof b === 'number') return a + b;
      if (typeof a === 'string' && typeof b === 'string') return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return a.concat(b);
      throw new TemplateRuntimeError(`Unsupported operand types for +: ${typeName(a)} and ${typeName(b)}`, pos);
    default: {
      if (typeof a !== 'number' || typeof b !== 'number') {
        throw new TemplateRuntimeError(`Unsupported operand types for ${op}: ${typeName(a)} and ${typeName(b)}`, pos);
      }
      if (op === '-') return a - b;
      if (op === '*') return a * b;
      if (b === 0) throw new TemplateRuntimeError('Division by zero', pos);
      return op === '/' ? a / b : a % b;
    }
  }
}
