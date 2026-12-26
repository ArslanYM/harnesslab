// Built-in param types for patterns like "/users/:id<int>".

export const PARAM_TYPES = Object.freeze({
  int: { pattern: /^[0-9]+$/, parse: (value) => Number(value) },
  slug: { pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, parse: (value) => value },
  uuid: {
    pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    parse: (value) => value,
  },
  alpha: { pattern: /^[A-Za-z]+$/, parse: (value) => value },
});

export function isParamType(name) {
  return Object.hasOwn(PARAM_TYPES, name);
}

/** Does `value` (a string) satisfy `type`? Untyped (null) params accept anything. */
export function matchesType(type, value) {
  if (type === null || type === undefined) return true;
  return PARAM_TYPES[type].pattern.test(value);
}

/** Convert a matched value to its typed form. */
export function convertParam(type, value) {
  if (type === null || type === undefined) return value;
  return PARAM_TYPES[type].parse(value);
}
