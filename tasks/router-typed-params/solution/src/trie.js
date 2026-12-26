// A segment trie for route lookup.
//
// Each node has static children (by segment text), param children (one per
// param type; typed ones in first-registration order, the untyped one last)
// and at most one wildcard child. Terminal nodes hold a Map from HTTP method to
// an entry { route, keys, types } where `keys` are the param names along the
// path and `types` their param types (null when untyped). Lookup prefers
// static children, then param children, then the wildcard, and backtracks
// when a branch dead-ends.

import { RouteDefinitionError } from './errors.js';
import { matchesType } from './param-types.js';
import { expandOptional, formatPattern } from './pattern.js';

class Node {
  constructor(label) {
    this.label = label;
    this.statics = new Map();
    this.params = [];
    this.wildcard = null;
    this.handlers = new Map();
  }

  /** Param child for `type` (null = untyped), created on demand. */
  paramChild(type) {
    let entry = this.params.find((p) => p.type === type);
    if (!entry) {
      entry = { type, node: new Node(type ? `:<${type}>` : ':') };
      if (type === null) this.params.push(entry);
      else {
        const untyped = this.params.findIndex((p) => p.type === null);
        if (untyped === -1) this.params.push(entry);
        else this.params.splice(untyped, 0, entry);
      }
    }
    return entry.node;
  }

  get isTerminal() {
    return this.handlers.size > 0;
  }
}

export class RouteTrie {
  constructor() {
    this.root = new Node('/');
    this.size = 0;
  }

  /** Insert a route for `method` along `tokens` (optional params are expanded). */
  insert(tokens, method, route) {
    for (const variant of expandOptional(tokens)) {
      this.#insertVariant(variant, method, route);
    }
    this.size += 1;
  }

  #insertVariant(tokens, method, route) {
    let node = this.root;
    const keys = [];
    const types = [];
    for (const token of tokens) {
      if (token.type === 'static') {
        let child = node.statics.get(token.value);
        if (!child) {
          child = new Node(token.value);
          node.statics.set(token.value, child);
        }
        node = child;
      } else if (token.type === 'param') {
        node = node.paramChild(token.paramType ?? null);
        keys.push(token.name);
        types.push(token.paramType ?? null);
      } else {
        if (!node.wildcard) node.wildcard = new Node('*');
        node = node.wildcard;
        keys.push(token.name);
        types.push(null);
      }
    }
    if (node.handlers.has(method)) {
      const existing = node.handlers.get(method).route;
      throw new RouteDefinitionError(
        `Route conflict: ${method} ${formatPattern(tokens)} overlaps ${existing.method} ${existing.pattern}`,
      );
    }
    node.handlers.set(method, { route, keys, types });
  }

  /**
   * Return every terminal node matching `segments`, in priority order, as
   * [{ node, values }] where `values` are the captured param values.
   */
  matchAll(segments) {
    const results = [];
    this.#walk(this.root, segments, 0, [], results);
    return results;
  }

  #walk(node, segments, index, values, results) {
    if (index === segments.length) {
      if (node.isTerminal) results.push({ node, values: values.slice() });
      return;
    }
    const segment = segments[index];

    const staticChild = node.statics.get(segment);
    if (staticChild) this.#walk(staticChild, segments, index + 1, values, results);

    if (segment !== '') {
      for (const { type, node: child } of node.params) {
        if (!matchesType(type, segment)) continue;
        values.push(segment);
        this.#walk(child, segments, index + 1, values, results);
        values.pop();
      }
    }

    if (node.wildcard && node.wildcard.isTerminal) {
      const rest = segments.slice(index);
      if (rest.every((s) => s !== '')) {
        values.push(rest.join('/'));
        results.push({ node: node.wildcard, values: values.slice() });
        values.pop();
      }
    }
  }

  /**
   * Find the route for a method. Returns { entry, values, allowed } where
   * `entry` is { route, keys } (or null) and `allowed` is the set of methods
   * accepted by any matching terminal.
   */
  find(method, segments) {
    const matches = this.matchAll(segments);
    const allowed = new Set();
    let found = null;
    let headFallback = null;
    for (const { node, values } of matches) {
      for (const m of node.handlers.keys()) allowed.add(m);
      if (!found) {
        const entry = node.handlers.get(method) ?? node.handlers.get('ALL');
        if (entry) found = { entry, values };
      }
      if (!headFallback && method === 'HEAD' && node.handlers.has('GET')) {
        headFallback = { entry: node.handlers.get('GET'), values };
      }
    }
    const chosen = found ?? headFallback;
    return { entry: chosen?.entry ?? null, values: chosen?.values ?? [], allowed };
  }

  /** Depth-first list of every (method, route) pair, for debugging. */
  dump() {
    const lines = [];
    const visit = (node, path) => {
      for (const [method, { route }] of node.handlers) lines.push(`${method} ${path || '/'} -> ${route.pattern}`);
      for (const [label, child] of [...node.statics].sort(([a], [b]) => a.localeCompare(b))) visit(child, `${path}/${label}`);
      for (const { type, node: child } of node.params) visit(child, `${path}/:${type ? `<${type}>` : ''}`);
      if (node.wildcard) visit(node.wildcard, `${path}/*`);
    };
    visit(this.root, '');
    return lines;
  }
}
