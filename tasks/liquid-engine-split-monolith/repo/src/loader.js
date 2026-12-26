/**
 * Partial loaders. A loader is `{ load(name) -> source string }` and throws
 * a plain Error when the partial does not exist; the engine turns that into
 * a LiquidRenderError pointing at the {% include %} tag.
 */

function normalize(name) {
  let n = String(name).trim().replace(/\\/g, '/');
  if (n.startsWith('./')) n = n.slice(2);
  if (n.endsWith('.liquid')) n = n.slice(0, -'.liquid'.length);
  return n;
}

export function createMemoryLoader(partials = {}) {
  const table = new Map();
  for (const [name, source] of Object.entries(partials)) {
    table.set(normalize(name), String(source));
  }
  return {
    load(name) {
      const key = normalize(name);
      if (!table.has(key)) throw new Error(`Partial "${name}" not found`);
      return table.get(key);
    },
    has(name) {
      return table.has(normalize(name));
    },
    set(name, source) {
      table.set(normalize(name), String(source));
    },
  };
}
