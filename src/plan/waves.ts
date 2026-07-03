/**
 * Wave assignment for migration plan
 * Per m3-plan-ledger-verify.md §5 Task M3.2
 *
 * Wave 0: cross-cutting prerequisites ($$ shim, theme tokens, shared proxy modules)
 * L3: wrappers co-wave'd with entangled collections/proxies (§6.2 cluster rule)
 * All others: assigned by longest-path-in-deps
 */

export interface WaveNode {
  id: string;
  deps: string[];
  flags?: Set<string>;
  kind?: string;
}

export interface WaveAssignment {
  wave: number;
  nodes: string[];
  reason?: string;
}

export interface WaveResult {
  waves: WaveAssignment[];
  waveMap: Map<string, number>; // node id → wave number
  clusters: string[][]; // L3 co-wave groups
}

/** Wave-0 candidates by naming convention */
const WAVE0_PATTERNS = [
  /^sh?im$/i,
  /^\$\$?shim/i,
  /theme[-_]?tokens?/i,
  /shared[-_]?proxy/i,
  /^webix[-_]?proxy$/i,
  /globals?\.(ts|js)$/i,
];

/** Determine if a node is a wave-0 prerequisite */
function isWave0Prereq(node: WaveNode): boolean {
  if (node.kind === 'shim' || node.kind === '$$' || node.kind === 'theme-tokens') return true;
  if (WAVE0_PATTERNS.some((p) => p.test(node.id))) return true;
  return false;
}

/** L3 wrapper kinds (copied from M2 WX-WRAPPER) */
const L3_KINDS = ['wrapper-l3', 'wrapper-leak-data', 'wrapper-leak-registry'];

/** Determine if a node is L3 */
function isL3(node: WaveNode): boolean {
  return L3_KINDS.includes(node.kind ?? '');
}

/** Assign waves to nodes */
export function assignWaves(nodes: WaveNode[]): WaveResult {
  const idSet = new Set(nodes.map((n) => n.id));

  // Identify wave-0 nodes
  const wave0Ids = new Set<string>();
  for (const node of nodes) {
    if (isWave0Prereq(node)) wave0Ids.add(node.id);
  }

  // Identify L3 nodes for co-wave clustering
  const l3Nodes = nodes.filter((n) => isL3(n));

  // Build dep graph (node id → ids it depends on, only within corpus)
  const depsOf = new Map<string, string[]>();
  for (const node of nodes) {
    depsOf.set(node.id, node.deps.filter((d) => idSet.has(d)));
  }

  // Remaining nodes (not pre-assigned)
  const remaining = new Set<string>(nodes.map((n) => n.id));

  // Remove wave-0 from remaining
  for (const id of wave0Ids) remaining.delete(id);

  // Compute wave for each remaining node using longest-path-in-deps
  const waveMap = new Map<string, number>();
  waveMap.set('.', 0); // sentinel for comparison

  // Add wave-0 nodes to waveMap
  for (const id of wave0Ids) {
    waveMap.set(id, 0);
  }

  // Sort remaining by id for determinism
  const sorted = [...remaining].sort();

  for (const id of sorted) {
    const deps = depsOf.get(id) ?? [];
    let maxWave = 0;
    for (const dep of deps) {
      const depWave = waveMap.get(dep);
      if (depWave !== undefined) {
        maxWave = Math.max(maxWave, depWave + 1);
      }
    }
    // Boost wave if dependent on L3 nodes (co-wave with them)
    const hasL3Dep = deps.some((d) => l3Nodes.some((l) => l.id === d));
    if (hasL3Dep) {
      // Find the highest wave among L3 deps
      for (const l3 of l3Nodes) {
        if (deps.includes(l3.id)) {
          const l3Wave = waveMap.get(l3.id) ?? 0;
          maxWave = Math.max(maxWave, l3Wave);
        }
      }
    }
    waveMap.set(id, maxWave);
  }

  // Build L3 co-wave clusters
  const l3Ids = new Set(l3Nodes.map((n) => n.id));
  const clusters: string[][] = [];
  // Group L3 nodes that depend on each other
  for (const l3 of l3Nodes) {
    const clusterDeps = l3.deps.filter((d) => l3Ids.has(d));
    const clusterMembers = [l3.id, ...clusterDeps].sort();
    if (clusterMembers.length > 1) {
      clusters.push([...new Set(clusterMembers)]);
    }
  }

  // Assemble waves array
  const waveGroups = new Map<number, string[]>();
  for (const id of wave0Ids) {
    if (!waveGroups.has(0)) waveGroups.set(0, []);
    waveGroups.get(0)!.push(id);
  }
  for (const [id, wave] of waveMap) {
    if (id === '.') continue;
    if (!waveGroups.has(wave)) waveGroups.set(wave, []);
    waveGroups.get(wave)!.push(id);
  }

  const waves: WaveAssignment[] = [];
  const allWaves = [...waveGroups.keys()].sort((a, b) => a - b);
  for (const wave of allWaves) {
    const members = [...waveGroups.get(wave)!].sort();
    const reason = wave === 0 ? 'prerequisite ($$ shim, theme tokens, shared proxy)' : undefined;
    waves.push({ wave, nodes: members, reason });
  }

  return { waves, waveMap, clusters };
}
