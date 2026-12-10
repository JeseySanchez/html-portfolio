/**
 * Prerequisite-graph utilities. An edge { from, to } means "from must be learned before to".
 * Pure functions; no I/O.
 */
export interface Edge {
  from: string;
  to: string;
}

function adjacency(edges: Iterable<Edge>) {
  const out = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!out.has(e.from)) out.set(e.from, new Set());
    out.get(e.from)!.add(e.to);
  }
  return out;
}

/** Returns one cycle as a list of nodes (first node repeated at the end), or null if the graph is acyclic. */
export function findCycle(edges: Iterable<Edge>): string[] | null {
  const out = adjacency(edges);
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  // Iterative DFS so large graphs cannot overflow the call stack.
  for (const start of out.keys()) {
    if (state.has(start)) continue;
    const iters: { node: string; next: Iterator<string> }[] = [{ node: start, next: (out.get(start) ?? new Set()).values() }];
    state.set(start, 'visiting');
    stack.push(start);
    while (iters.length > 0) {
      const top = iters[iters.length - 1]!;
      const step = top.next.next();
      if (step.done) {
        state.set(top.node, 'done');
        stack.pop();
        iters.pop();
        continue;
      }
      const child = step.value;
      const s = state.get(child);
      if (s === 'visiting') return [...stack.slice(stack.indexOf(child)), child];
      if (s === 'done') continue;
      state.set(child, 'visiting');
      stack.push(child);
      iters.push({ node: child, next: (out.get(child) ?? new Set()).values() });
    }
  }
  return null;
}

function reachable(out: Map<string, Set<string>>, from: string, target: string): boolean {
  if (from === target) return true;
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length > 0) {
    const node = queue.shift()!;
    for (const next of out.get(node) ?? []) {
      if (next === target) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Adds `proposed` edges to an acyclic `existing` graph one at a time, skipping any edge that would
 * create a cycle (or is a self-loop or duplicate). Existing edges always win, so the shared concept
 * graph stays acyclic no matter what a single generation proposes.
 */
export function mergeAcyclic(existing: Edge[], proposed: Edge[]): { accepted: Edge[]; rejected: Edge[] } {
  const out = adjacency(existing);
  const accepted: Edge[] = [];
  const rejected: Edge[] = [];
  for (const e of proposed) {
    const duplicate = out.get(e.from)?.has(e.to) ?? false;
    if (duplicate) continue;
    if (e.from === e.to || reachable(out, e.to, e.from)) {
      rejected.push(e);
      continue;
    }
    if (!out.has(e.from)) out.set(e.from, new Set());
    out.get(e.from)!.add(e.to);
    accepted.push(e);
  }
  return { accepted, rejected };
}
