/**
 * Error types shared by every stage of the engine.
 *
 * `pos` is always a 0-based offset into the full template source (or into
 * the expression source when an expression is parsed on its own).
 */
export class TemplateError extends Error {
  constructor(message, pos) {
    super(message);
    this.name = 'TemplateError';
    this.pos = pos;
  }
}

/** Raised while tokenizing or parsing (templates and expressions). */
export class TemplateSyntaxError extends TemplateError {
  constructor(message, pos) {
    super(message, pos);
    this.name = 'TemplateSyntaxError';
  }
}

/** Raised while rendering / evaluating. */
export class TemplateRuntimeError extends TemplateError {
  constructor(message, pos) {
    super(message, pos);
    this.name = 'TemplateRuntimeError';
  }
}

/**
 * Convert an offset into a 1-based { line, column } pair.
 * Offsets past the end are clamped to the end of the source.
 */
export function locate(source, pos) {
  const end = Math.max(0, Math.min(pos, source.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < end; i++) {
    if (source[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

/**
 * Human readable report with the offending line and a caret, e.g.
 *
 *   TemplateSyntaxError: Unexpected token ")" (page.html:2:9)
 *     2 | Hello {{ ) }}
 *       |          ^
 */
export function formatError(source, err, name = 'template') {
  if (!(err instanceof TemplateError) || typeof err.pos !== 'number') {
    return String(err && err.message ? err.message : err);
  }
  const { line, column } = locate(source, err.pos);
  const lines = source.split('\n');
  const text = lines[line - 1] ?? '';
  const gutter = String(line);
  const pad = ' '.repeat(gutter.length);
  return [
    `${err.name}: ${err.message} (${name}:${line}:${column})`,
    `  ${gutter} | ${text}`,
    `  ${pad} | ${' '.repeat(column - 1)}^`,
  ].join('\n');
}
