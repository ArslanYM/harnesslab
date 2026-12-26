import { parse } from './parser.js';
import { renderTemplate } from './runtime.js';
import { builtinFilters } from './filters.js';

/**
 * const env = new Environment({ filters: { shout: (v) => v + '!' } });
 * env.render('Hello {{ name | shout }}', { name: 'Ada' });
 */
export class Environment {
  constructor(options = {}) {
    this.filters = { ...builtinFilters, ...(options.filters || {}) };
  }

  addFilter(name, fn) {
    if (typeof fn !== 'function') throw new TypeError(`Filter "${name}" must be a function`);
    this.filters[name] = fn;
    return this;
  }

  compile(source) {
    if (typeof source !== 'string') throw new TypeError('Template source must be a string');
    return new Template(this, parse(source), source);
  }

  render(source, context = {}) {
    return this.compile(source).render(context);
  }
}

export class Template {
  constructor(env, ast, source) {
    this.env = env;
    this.ast = ast;
    this.source = source;
  }

  render(context = {}) {
    return renderTemplate(this.ast, context, { filters: this.env.filters });
  }
}
