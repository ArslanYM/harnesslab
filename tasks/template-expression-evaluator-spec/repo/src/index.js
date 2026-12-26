import { parseTemplate } from './parser.js';
import { renderTemplate } from './render.js';
import { builtinFilters, SafeString } from './filters.js';
import { formatError } from './errors.js';

export { TemplateError, TemplateSyntaxError, TemplateRuntimeError, formatError, locate } from './errors.js';
export { parseExpression, evaluateExpression, isTruthy } from './expression.js';
export { SafeString } from './filters.js';

/**
 * createEngine({ filters, autoescape = true, cacheSize = 100 })
 *
 *   const engine = createEngine({ filters: { shout: (v) => `${v}!` } });
 *   engine.render('Hi {{ name | shout }}', { name: 'Ada' }); // "Hi Ada!"
 *
 * Custom filters are merged over the built-ins. Compiled templates are cached
 * by source text (least recently used entries are evicted first).
 */
export function createEngine(options = {}) {
  const filters = Object.assign(Object.create(null), builtinFilters, options.filters || {});
  const autoescape = options.autoescape !== false;
  const cacheSize = options.cacheSize ?? 100;
  const cache = new Map();

  function compile(source) {
    if (typeof source !== 'string') {
      throw new TypeError('Template source must be a string');
    }
    if (cache.has(source)) {
      const hit = cache.get(source);
      cache.delete(source);
      cache.set(source, hit);
      return hit;
    }
    const template = parseTemplate(source);
    const compiled = {
      source,
      render(context = {}) {
        return renderTemplate(template, context, { filters, autoescape });
      },
    };
    if (cacheSize > 0) {
      cache.set(source, compiled);
      while (cache.size > cacheSize) {
        cache.delete(cache.keys().next().value);
      }
    }
    return compiled;
  }

  return {
    compile,
    render(source, context = {}) {
      return compile(source).render(context);
    },
    /** Like render(), but returns { ok, output } or { ok: false, error, report }. */
    tryRender(source, context = {}, name = 'template') {
      try {
        return { ok: true, output: compile(source).render(context) };
      } catch (error) {
        return { ok: false, error, report: formatError(source, error, name) };
      }
    },
    hasFilter(name) {
      return Object.prototype.hasOwnProperty.call(filters, name);
    },
  };
}

export function render(source, context = {}, options = {}) {
  return createEngine(options).render(source, context);
}

export function safe(value) {
  return new SafeString(value);
}
