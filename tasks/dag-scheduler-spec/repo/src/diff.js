// Compare two versions of a workflow graph.
//
// diffDags(before, after) returns
//   {
//     added: string[],                      jobs only in `after` (in `after` order)
//     removed: string[],                    jobs only in `before` (in `before` order)
//     changed: [{ id, field, from, to }],   duration/priority changes of jobs in both
//     edgesAdded: [from, to][],             dependency edges only in `after`
//     edgesRemoved: [from, to][],           dependency edges only in `before`
//   }

function edgeList(dag) {
  const edges = [];
  for (const id of dag.nodes()) {
    for (const s of dag.successors(id)) edges.push([id, s]);
  }
  return edges;
}

const key = ([a, b]) => `${a}\u0000${b}`;

export function diffDags(before, after) {
  const added = after.nodes().filter((id) => !before.hasNode(id));
  const removed = before.nodes().filter((id) => !after.hasNode(id));
  const changed = [];
  for (const id of after.nodes()) {
    if (!before.hasNode(id)) continue;
    const a = before.node(id);
    const b = after.node(id);
    for (const field of ['duration', 'priority']) {
      if (a[field] !== b[field]) changed.push({ id, field, from: a[field], to: b[field] });
    }
  }
  const beforeEdges = edgeList(before);
  const afterEdges = edgeList(after);
  const beforeKeys = new Set(beforeEdges.map(key));
  const afterKeys = new Set(afterEdges.map(key));
  return {
    added,
    removed,
    changed,
    edgesAdded: afterEdges.filter((e) => !beforeKeys.has(key(e))),
    edgesRemoved: beforeEdges.filter((e) => !afterKeys.has(key(e))),
  };
}

/** True when the two graphs have the same jobs, attributes and edges. */
export function sameDag(a, b) {
  const d = diffDags(a, b);
  return !d.added.length && !d.removed.length && !d.changed.length && !d.edgesAdded.length && !d.edgesRemoved.length;
}

/** Render a diff as "+ job", "- job", "~ job.field: from -> to", "+ edge a -> b", "- edge a -> b". */
export function formatDiff(d) {
  const lines = [];
  for (const id of d.added) lines.push(`+ ${id}`);
  for (const id of d.removed) lines.push(`- ${id}`);
  for (const c of d.changed) lines.push(`~ ${c.id}.${c.field}: ${c.from} -> ${c.to}`);
  for (const [a, b] of d.edgesAdded) lines.push(`+ edge ${a} -> ${b}`);
  for (const [a, b] of d.edgesRemoved) lines.push(`- edge ${a} -> ${b}`);
  return lines.join('\n');
}
