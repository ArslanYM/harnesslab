import { TemplateRuntimeError } from './errors.js';
import { evaluateExpression, isTruthy } from './expression.js';
import { SafeString, escapeHtml } from './filters.js';

/**
 * Render a parsed template.
 *
 * Scopes are plain objects. A `for` loop renders its body with a NEW scope
 * object (a shallow copy of the outer scope plus the loop variables), so a
 * `set` inside a loop does not leak out of it, while a `set` at the top level
 * is visible to everything after it.
 *
 * @param {object} template  result of parseTemplate()
 * @param {object} context   variables (own enumerable properties are used)
 * @param {object} options   { filters, autoescape }
 */
export function renderTemplate(template, context, options) {
  const scope = { ...context };
  const out = [];
  renderBody(template.body, scope, options, out);
  return out.join('');
}

function renderBody(body, scope, options, out) {
  for (const node of body) {
    switch (node.type) {
      case 'text':
        out.push(node.value);
        break;
      case 'output':
        out.push(stringify(evaluateExpression(node.expr, scope, options.filters), options));
        break;
      case 'if':
        renderIf(node, scope, options, out);
        break;
      case 'for':
        renderFor(node, scope, options, out);
        break;
      case 'set':
        scope[node.name] = evaluateExpression(node.expr, scope, options.filters);
        break;
      default:
        throw new TemplateRuntimeError(`Unknown node type "${node.type}"`, 0);
    }
  }
}

function renderIf(node, scope, options, out) {
  for (const branch of node.branches) {
    if (isTruthy(evaluateExpression(branch.test, scope, options.filters))) {
      renderBody(branch.body, scope, options, out);
      return;
    }
  }
  if (node.otherwise) renderBody(node.otherwise, scope, options, out);
}

function renderFor(node, scope, options, out) {
  const value = evaluateExpression(node.iterable, scope, options.filters);
  const entries = toEntries(value, node);
  if (entries.length === 0) {
    if (node.otherwise) renderBody(node.otherwise, scope, options, out);
    return;
  }
  const length = entries.length;
  entries.forEach(([key, item], index) => {
    const inner = { ...scope };
    if (node.key !== null) inner[node.key] = key;
    inner[node.value] = item;
    inner.loop = {
      index: index + 1,
      index0: index,
      first: index === 0,
      last: index === length - 1,
      length,
    };
    renderBody(node.body, inner, options, out);
  });
}

/**
 * Normalize what a for loop can iterate into [key, value] pairs.
 *   arrays  -> [index, item]
 *   strings -> [index, character]
 *   objects -> [key, value] for own enumerable keys (insertion order)
 *   null / undefined -> no iterations (the else branch renders)
 */
function toEntries(value, node) {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.map((item, i) => [i, item]);
  if (typeof value === 'string') return [...value].map((ch, i) => [i, ch]);
  if (value instanceof Map) return [...value.entries()];
  if (typeof value === 'object') return Object.entries(value);
  throw new TemplateRuntimeError(
    `Cannot iterate over ${typeof value}`,
    node.iterable && typeof node.iterable.pos === 'number' ? node.iterable.pos : 0,
  );
}

function stringify(value, options) {
  if (value instanceof SafeString) return value.value;
  if (value === null || value === undefined) return '';
  let text;
  if (Array.isArray(value)) text = value.map((v) => (v === null || v === undefined ? '' : String(v))).join(',');
  else text = String(value);
  return options.autoescape ? escapeHtml(text) : text;
}
