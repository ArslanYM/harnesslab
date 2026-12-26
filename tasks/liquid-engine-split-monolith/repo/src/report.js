import { LiquidError } from './liquid.js';

/**
 * Format an error for terminal output with the offending line and a caret.
 *
 *   formatLiquidError(err, source, 'email.liquid')
 *   // email.liquid:3:7: LiquidSyntaxError: Unknown tag "endfi"
 *   //   3 | {% endfi %}
 *   //     |    ^
 */
export function formatLiquidError(err, source, name = 'template') {
  if (!(err instanceof LiquidError)) {
    return `${name}: ${err && err.message ? err.message : String(err)}`;
  }
  const lines = source.split('\n');
  const text = lines[err.line - 1] ?? '';
  const gutter = String(err.line);
  return [
    `${name}:${err.line}:${err.column}: ${err.name}: ${err.reason}`,
    `  ${gutter} | ${text}`,
    `  ${' '.repeat(gutter.length)} | ${' '.repeat(err.column - 1)}^`,
  ].join('\n');
}
