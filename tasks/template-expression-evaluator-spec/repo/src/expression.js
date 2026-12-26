/**
 * Expression language: tokenizer, parser and evaluator.
 *
 * Not implemented yet: see the task description for the specification.
 * parser.js calls parseExpression() for every {{ output }} and for the
 * expressions in {% if %}, {% elif %}, {% for %} and {% set %};
 * render.js calls evaluateExpression() and isTruthy().
 */
export function parseExpression(source, offset = 0) {
  throw new Error('parseExpression is not implemented');
}

export function evaluateExpression(ast, scope, filters) {
  throw new Error('evaluateExpression is not implemented');
}

export function isTruthy(value) {
  throw new Error('isTruthy is not implemented');
}
