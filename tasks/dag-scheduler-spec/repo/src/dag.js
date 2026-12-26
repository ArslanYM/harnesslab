// Directed acyclic graph of jobs with durations and priorities, plus the analyses the planner
// needs: topological order, levels, ancestors/descendants, critical path, target subgraphs and a
// list-scheduling simulation on N workers.
//
// NOT IMPLEMENTED YET: see the specification in the task description. The rest of the codebase
// (workflow.js, plan.js, explain.js, diff.js, render.js) already calls into this module.

const todo = (what) => {
  throw new Error(`not implemented: ${what}`);
};

export class DagError extends Error {}

export class CycleError extends DagError {}

export class Dag {
  /** Number of nodes. */
  get size() {
    return todo('size');
  }

  addNode(id, options = {}) {
    return todo('addNode');
  }

  hasNode(id) {
    return todo('hasNode');
  }

  node(id) {
    return todo('node');
  }

  nodes() {
    return todo('nodes');
  }

  successors(id) {
    return todo('successors');
  }

  predecessors(id) {
    return todo('predecessors');
  }

  addEdge(from, to) {
    return todo('addEdge');
  }

  removeNode(id) {
    return todo('removeNode');
  }

  topoOrder() {
    return todo('topoOrder');
  }

  levels() {
    return todo('levels');
  }

  ancestors(id) {
    return todo('ancestors');
  }

  descendants(id) {
    return todo('descendants');
  }

  criticalPath() {
    return todo('criticalPath');
  }

  subgraph(ids) {
    return todo('subgraph');
  }

  schedule(options = {}) {
    return todo('schedule');
  }
}
