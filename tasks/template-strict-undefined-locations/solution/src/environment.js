import { parse } from './parser.js';
import { renderTemplate } from './runtime.js';
import { builtinFilters } from './filters.js';
import { addLocation } from './errors.js';

const DEFAULT_NAME = '<template>';

/**
 * const env = new Environment({ filters: { shout: (v) => v + '!' }, strict: true });
 * env.render('Hello {{ name | shout }}', { name: 'Ada' }, { name: 'greeting.html' });
 */
export class Environment {
  constructor(options = {}) {
    this.filters = { ...builtinFilters, ...(options.filters || {}) };
    this.strict = options.strict === true;
  }

  addFilter(name, fn) {
    if (typeof fn !== 'function') throw new TypeError(`Filter "${name}" must be a function`);
    this.filters[name] = fn;
    return this;
  }

  compile(source, options = {}) {
    if (typeof source !== 'string') throw new TypeError('Template source must be a string');
    const name = options.name ?? DEFAULT_NAME;
    let ast;
    try {
      ast = parse(source);
    } catch (err) {
      throw addLocation(err, source, name);
    }
    return new Template(this, ast, source, name);
  }

  render(source, context = {}, options = {}) {
    return this.compile(source, options).render(context);
  }
}

export class Template {
  constructor(env, ast, source, name = DEFAULT_NAME) {
    this.env = env;
    this.ast = ast;
    this.source = source;
    this.name = name;
  }

  render(context = {}) {
    try {
      return renderTemplate(this.ast, context, {
        filters: this.env.filters,
        strict: this.env.strict,
        source: this.source,
      });
    } catch (err) {
      throw addLocation(err, this.source, this.name);
    }
  }
}
