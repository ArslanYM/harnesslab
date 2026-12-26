/**
 * Errors raised by the engine. `pos` is a 0-based offset into the template
 * source when the stage that raised the error knows it.
 */
export class TemplateError extends Error {
  constructor(message, pos) {
    super(message);
    this.name = 'TemplateError';
    this.pos = pos;
  }
}

export class TemplateSyntaxError extends TemplateError {
  constructor(message, pos) {
    super(message, pos);
    this.name = 'TemplateSyntaxError';
  }
}

export class TemplateRuntimeError extends TemplateError {
  constructor(message, pos) {
    super(message, pos);
    this.name = 'TemplateRuntimeError';
  }
}

/** Strict mode: a variable or property that does not exist was used. */
export class UndefinedError extends TemplateRuntimeError {
  constructor(message, pos) {
    super(message, pos);
    this.name = 'UndefinedError';
  }
}

/** 1-based line and column of `pos` in `source`. */
export function locate(source, pos) {
  let line = 1;
  let lineStart = 0;
  const end = Math.max(0, Math.min(pos, source.length));
  for (let i = 0; i < end; i++) {
    if (source[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

/**
 * Attach template name, line, column and a snippet to a TemplateError that
 * has a position. Other errors are returned unchanged.
 */
export function addLocation(err, source, templateName) {
  if (!(err instanceof TemplateError) || typeof err.pos !== 'number' || err.templateName !== undefined) return err;
  const { line, column } = locate(source, err.pos);
  const text = source.split('\n')[line - 1] ?? '';
  err.reason = err.message;
  err.templateName = templateName;
  err.line = line;
  err.column = column;
  err.snippet = `${text}\n${' '.repeat(column - 1)}^`;
  err.message = `${err.reason} (${templateName}:${line}:${column})`;
  return err;
}
