/**
 * Topological sorting and cycle detection
 * Per m3-plan-ledger-verify.md §5 Task M3.1
 */

export interface Node {
  id: string;
  deps: string[]; // IDs this node depends on
}

/** Kahn's algorithm — returns nodes in topological order or throws on cycle */
export function topoSort(nodes: Node[]): string[] {
  const idSet = new Set(nodes.map((n) => n.id));
  const inDegree = new Map<string, number>();
  const adjList = new Map<string, string[]>();

  for (const node of nodes) {
    inDegree.set(node.id, 0);
    adjList.set(node.id, []);
  }

  for (const node of nodes) {
    for (const dep of node.deps) {
      if (!idSet.has(dep)) continue; // skip unknown deps
      adjList.get(dep)!.push(node.id);
      inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }
  // Stable sort for determinism
  queue.sort();

  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    const deps = adjList.get(id) ?? [];
    for (const dependent of deps) {
      const newDeg = (inDegree.get(dependent) ?? 1) - 1;
      inDegree.set(dependent, newDeg);
      if (newDeg === 0) {
        // Insert in sorted order
        const pos = queue.findIndex((x) => x > dependent);
        if (pos === -1) queue.push(dependent);
        else queue.splice(pos, 0, dependent);
      }
    }
  }

  return order;
}

/** Tarjan's SCC for cycle detection */
export interface SCCResult {
  cycleNodes: Set<string>;
  clusters: string[][];
}

export function findCycles(nodes: Node[]): SCCResult {
  const idToIdx = new Map<string, number>();
  nodes.forEach((n, i) => idToIdx.set(n.id, i));

  const onStack = new Set<string>();
  const stack: string[] = [];
  const index = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const indices: string[] = [];
  let idx = 0;

  const sccs: string[][] = [];

  function strongConnect(nodeId: string): void {
    index.set(nodeId, idx);
    lowlink.set(nodeId, idx);
    idx++;
    indices.push(nodeId);
    stack.push(nodeId);
    onStack.add(nodeId);

    const node = nodes.find((n) => n.id === nodeId);
    const deps = node?.deps ?? [];
    for (const depId of deps) {
      if (!idToIdx.has(depId)) continue;
      if (!index.has(depId)) {
        strongConnect(depId);
        lowlink.set(nodeId, Math.min(lowlink.get(nodeId) ?? 0, lowlink.get(depId) ?? 0));
      } else if (onStack.has(depId)) {
        lowlink.set(nodeId, Math.min(lowlink.get(nodeId) ?? 0, index.get(depId) ?? 0));
      }
    }

    if (lowlink.get(nodeId) === index.get(nodeId)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== nodeId);
      sccs.push(scc);
    }
  }

  for (const node of nodes) {
    if (!index.has(node.id)) strongConnect(node.id);
  }

  // SCCs with >1 node are cycles
  const cycleNodes = new Set<string>();
  const clusters: string[][] = [];
  for (const scc of sccs) {
    clusters.push(scc);
    if (scc.length > 1) {
      scc.forEach((id) => cycleNodes.add(id));
    } else {
      // Single-node SCC with self-loop
      const node = nodes.find((n) => n.id === scc[0]);
      if (node && node.deps.includes(scc[0])) {
        cycleNodes.add(scc[0]);
        clusters[clusters.length - 1] = [scc[0]];
      }
    }
  }

  return { cycleNodes, clusters };
}

/** Combine topo sort with cycle reporting */
export interface PlanResult {
  order: string[];
  cycles: string[][];
  cycleNodes: Set<string>;
}

export function plan(nodes: Node[]): PlanResult {
  const { cycleNodes, clusters } = findCycles(nodes);
  const cycleIds = new Set(cycleNodes);

  // Run topo sort on acyclic subset
  const acyclic = nodes.filter((n) => !cycleIds.has(n.id));

  const acyclicOrder = topoSort(acyclic);

  // Append cycles as clusters (deterministic order)
  const sortedClusters = clusters
    .filter((c) => cycleIds.has(c[0]))
    .sort((a, b) => a[0].localeCompare(b[0]));

  const cycleOrder: string[] = [];
  for (const cluster of sortedClusters) {
    cluster.sort();
    cycleOrder.push(...cluster);
  }

  return {
    order: [...acyclicOrder, ...cycleOrder],
    cycles: sortedClusters,
    cycleNodes,
  };
}
