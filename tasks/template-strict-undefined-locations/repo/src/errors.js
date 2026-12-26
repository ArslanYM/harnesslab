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
