import { standardFilters } from './filters.js';
import { createMemoryLoader } from './loader.js';
import { parse } from './liquid/parser.js';
import { renderTemplate } from './liquid/render.js';

export { LiquidError, LiquidSyntaxError, LiquidRenderError } from './liquid/errors.js';
export { tokenize } from './liquid/lexer.js';
export { parse } from './liquid/parser.js';

export class Liquid {
  constructor(options = {}) {
    this.filters = { ...standardFilters, ...(options.filters || {}) };
    this.loader = options.loader || createMemoryLoader(options.partials || {});
    this.cache = new Map();
  }

  registerFilter(name, fn) {
    if (typeof fn !== 'function') throw new TypeError(`Filter "${name}" must be a function`);
    this.filters[name] = fn;
    return this;
  }

  parse(source) {
    if (typeof source !== 'string') throw new TypeError('Template source must be a string');
    let template = this.cache.get(source);
    if (!template) {
      template = parse(source);
      this.cache.set(source, template);
    }
    return template;
  }

  render(template, context = {}) {
    return renderTemplate(template, context, {
      filters: this.filters,
      loadPartial: (name) => this.parse(this.loader.load(name)),
    });
  }

  parseAndRender(source, context = {}) {
    return this.render(this.parse(source), context);
  }
}
