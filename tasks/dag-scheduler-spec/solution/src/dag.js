// Directed acyclic graph of jobs with durations and priorities, plus the analyses the planner
// needs: topological order, levels, ancestors/descendants, critical path, target subgraphs and a
// list-scheduling simulation on N workers.

export class DagError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DagError';
    this.code = code;
  }
}

export class CycleError extends DagError {
  constructor(cycle) {
    super('CYCLE', `cycle: ${cycle.join(' -> ')}`);
    this.name = 'CycleError';
    this.cycle = cycle;
  }
}

export class Dag {
  #nodes = new Map(); // id -> { id, duration, priority, index }
  #succ = new Map(); // id -> id[]
  #pred = new Map(); // id -> id[]
  #edges = []; // [from, to] in insertion order
  #counter = 0;

  get size() {
    return this.#nodes.size;
  }

  addNode(id, options = {}) {
    if (typeof id !== 'string' || id === '') throw new TypeError('node id must be a non-empty string');
    if (this.#nodes.has(id)) throw new DagError('DUPLICATE_NODE', `duplicate node "${id}"`);
    const { duration = 0, priority = 0 } = options;
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) {
      throw new TypeError(`invalid duration for node "${id}"`);
    }
    if (!Number.isInteger(priority)) throw new TypeError(`invalid priority for node "${id}"`);
    this.#nodes.set(id, { id, duration, priority, index: this.#counter++ });
    this.#succ.set(id, []);
    this.#pred.set(id, []);
    return this;
  }

  #require(id) {
    if (!this.#nodes.has(id)) throw new DagError('UNKNOWN_NODE', `unknown node "${id}"`);
    return this.#nodes.get(id);
  }

  hasNode(id) {
    return this.#nodes.has(id);
  }

  node(id) {
    const { duration, priority } = this.#require(id);
    return { id, duration, priority };
  }

  nodes() {
    return [...this.#nodes.keys()];
  }

  successors(id) {
    this.#require(id);
    return [...this.#succ.get(id)];
  }

  predecessors(id) {
    this.#require(id);
    return [...this.#pred.get(id)];
  }

  addEdge(from, to) {
    this.#require(from);
    this.#require(to);
    if (from === to) throw new DagError('SELF_LOOP', `self loop on "${from}"`);
    if (this.#succ.get(from).includes(to)) return this;
    const back = this.#shortestPath(to, from);
    if (back) throw new CycleError([from, ...back]);
    this.#succ.get(from).push(to);
    this.#pred.get(to).push(from);
    this.#edges.push([from, to]);
    return this;
  }

  /** BFS along successor edges; returns [start, ..., goal] or null. */
  #shortestPath(start, goal) {
    const parent = new Map([[start, null]]);
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      if (cur === goal) {
        const path = [];
        for (let n = goal; n !== null; n = parent.get(n)) path.unshift(n);
        return path;
      }
      for (const next of this.#succ.get(cur)) {
        if (!parent.has(next)) {
          parent.set(next, cur);
          queue.push(next);
        }
      }
    }
    return null;
  }

  removeNode(id) {
    this.#require(id);
    for (const s of this.#succ.get(id)) this.#pred.set(s, this.#pred.get(s).filter((p) => p !== id));
    for (const p of this.#pred.get(id)) this.#succ.set(p, this.#succ.get(p).filter((s) => s !== id));
    this.#succ.delete(id);
    this.#pred.delete(id);
    this.#nodes.delete(id);
    this.#edges = this.#edges.filter(([a, b]) => a !== id && b !== id);
    return this;
  }

  #before = (a, b) => {
    const x = this.#nodes.get(a);
    const y = this.#nodes.get(b);
    return y.priority - x.priority || x.index - y.index;
  };

  topoOrder() {
    const waiting = new Map([...this.#nodes.keys()].map((id) => [id, this.#pred.get(id).length]));
    const ready = [...this.#nodes.keys()].filter((id) => waiting.get(id) === 0);
    const order = [];
    while (ready.length) {
      ready.sort(this.#before);
      const id = ready.shift();
      order.push(id);
      for (const s of this.#succ.get(id)) {
        waiting.set(s, waiting.get(s) - 1);
        if (waiting.get(s) === 0) ready.push(s);
      }
    }
    return order;
  }

  levels() {
    const level = new Map();
    for (const id of this.topoOrder()) {
      const preds = this.#pred.get(id);
      level.set(id, preds.length ? 1 + Math.max(...preds.map((p) => level.get(p))) : 0);
    }
    const out = [];
    for (const id of this.#nodes.keys()) (out[level.get(id)] ??= []).push(id);
    return out;
  }

  #reach(id, edges) {
    this.#require(id);
    const seen = new Set();
    const stack = [...edges.get(id)];
    while (stack.length) {
      const n = stack.pop();
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(...edges.get(n));
    }
    return this.topoOrder().filter((n) => seen.has(n));
  }

  ancestors(id) {
    return this.#reach(id, this.#pred);
  }

  descendants(id) {
    return this.#reach(id, this.#succ);
  }

  criticalPath() {
    const finish = new Map();
    const via = new Map();
    for (const id of this.topoOrder()) {
      let best = null;
      for (const p of this.#pred.get(id)) {
        if (best === null || finish.get(p) > finish.get(best) ||
            (finish.get(p) === finish.get(best) && this.#nodes.get(p).index < this.#nodes.get(best).index)) {
          best = p;
        }
      }
      finish.set(id, this.#nodes.get(id).duration + (best === null ? 0 : finish.get(best)));
      via.set(id, best);
    }
    let end = null;
    for (const id of this.#nodes.keys()) {
      if (end === null || finish.get(id) > finish.get(end)) end = id;
    }
    if (end === null) return { length: 0, path: [] };
    const path = [];
    for (let n = end; n !== null; n = via.get(n)) path.unshift(n);
    return { length: finish.get(end), path };
  }

  subgraph(ids) {
    const keep = new Set();
    for (const id of ids) {
      this.#require(id);
      keep.add(id);
      for (const a of this.ancestors(id)) keep.add(a);
    }
    const sub = new Dag();
    for (const n of this.#nodes.values()) {
      if (keep.has(n.id)) sub.addNode(n.id, { duration: n.duration, priority: n.priority });
    }
    for (const [from, to] of this.#edges) {
      if (keep.has(from) && keep.has(to)) sub.addEdge(from, to);
    }
    return sub;
  }

  schedule({ workers = 1 } = {}) {
    if (!Number.isInteger(workers) || workers < 1) throw new RangeError('workers must be a positive integer');
    const waiting = new Map([...this.#nodes.keys()].map((id) => [id, this.#pred.get(id).length]));
    const ready = [...this.#nodes.keys()].filter((id) => waiting.get(id) === 0);
    const free = Array.from({ length: workers }, (_, i) => i);
    const running = []; // { id, worker, end }
    const slots = [];
    let now = 0;
    let makespan = 0;

    for (;;) {
      // Complete everything that ends now, in start order.
      for (let i = 0; i < running.length; ) {
        const r = running[i];
        if (r.end !== now) {
          i++;
          continue;
        }
        running.splice(i, 1);
        free.push(r.worker);
        makespan = Math.max(makespan, r.end);
        for (const s of this.#succ.get(r.id)) {
          waiting.set(s, waiting.get(s) - 1);
          if (waiting.get(s) === 0) ready.push(s);
        }
      }
      if (ready.length && free.length) {
        ready.sort(this.#before);
        free.sort((a, b) => a - b);
        while (ready.length && free.length) {
          const id = ready.shift();
          const worker = free.shift();
          const end = now + this.#nodes.get(id).duration;
          running.push({ id, worker, end });
          slots.push({ id, worker, start: now, end });
        }
      }
      if (running.some((r) => r.end === now)) continue;
      if (running.length === 0) break;
      now = Math.min(...running.map((r) => r.end));
    }
    return { makespan, slots };
  }
}
