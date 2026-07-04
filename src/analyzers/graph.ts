/**
 * dewebix analyze graph — typed entity dependency graph
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md
 *
 * Reads all entities + relations from the index; synthesises additional
 * `references` edges from WX-ID-DEF ↔ WX-ID-REF findings using the same
 * id-recovery helpers as blast-radius.
 *
 * Edge-kind coverage:
 *   - Implemented: `references`, `defines`, `contains` (from relations table)
 *   - Deferred to M3/M4: `wraps`, `leaks`, `styles`, `syncs_with`, `binds`,
 *     `saves_to`, `loads_from` (require WX-WRAPPER and WX-DP/SYNC/BIND relations)
 */

import type Database from 'better-sqlite3';
import { extractIdFromSnippet, extractIdsFromSource } from './_id-recovery.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export type EdgeKind =
  | 'references'
  | 'defines'
  | 'contains'
  | 'wraps'
  | 'leaks'
  | 'styles'
  | 'syncs_with'
  | 'binds'
  | 'saves_to'
  | 'loads_from';

export interface GraphNode {
  id: string;
  label: string;
  kind: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  weight: number;
}

export interface TypedGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  generatedAt: string;
}

export interface GraphOpts {
  /** BFS-limit the graph to ≤ depth hops around this entity id. */
  around?: string;
  /** Max depth when --around is set. Default: 3. */
  depth?: number;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** Get file path from file_id. */
function filePath(db: Database.Database, fileId: number): string {
  const row = db
    .prepare<[number], { path: string }>(`SELECT path FROM files WHERE id = ?`)
    .get(fileId) as { path: string } | undefined;
  return row?.path ?? `file:${fileId}`;
}

// ─── BFS subgraph filter ─────────────────────────────────────────────────────

/**
 * BFS over edges starting from a seed node.
 * Returns the set of node IDs reachable within maxDepth hops.
 */
function bfsSubgraph(
  edges: GraphEdge[],
  startId: string,
  maxDepth: number,
): Set<string> {
  const reachable = new Set<string>([startId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];

  // Build adjacency map.
  const adj = new Map<string, Array<{ to: string; kind: EdgeKind }>>();
  for (const edge of edges) {
    if (!adj.has(edge.from)) adj.set(edge.from, []);
    adj.get(edge.from)!.push({ to: edge.to, kind: edge.kind });
  }

  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    if (depth >= maxDepth) continue;

    const neighbors = adj.get(id) ?? [];
    for (const neighbor of neighbors) {
      if (!reachable.has(neighbor.to)) {
        reachable.add(neighbor.to);
        queue.push({ id: neighbor.to, depth: depth + 1 });
      }
    }
  }

  return reachable;
}

// ─── Main export ─────────────────────────────────────────────────────────────

/**
 * Build the typed dependency graph.
 *
 * Algorithm:
 *  1. Read all entities → nodes (label = entity name, kind = entity kind).
 *  2. Read all relations → edges (kind from row; weight default 1).
 *  3. Synthesize additional `references` edges from WX-ID-DEF ↔ WX-ID-REF findings.
 *  4. Deduplicate edges by (from, kind, to).
 *  5. Sort nodes by id asc; edges by (from, kind, to) asc.
 *  6. Apply --around BFS filter if supplied.
 *  7. generatedAt = fixed "1970-01-01T00:00:00.000Z" for snapshot stability.
 */
export function buildGraph(
  db: Database.Database,
  opts: GraphOpts = {},
): TypedGraph {
  // Step 1: collect nodes from entities table.
  const entityRows = db
    .prepare<[], { id: number; kind: string; name: string; file_id: number }>(
      `SELECT id, kind, name, file_id FROM entities`,
    )
    .all() as Array<{ id: number; kind: string; name: string; file_id: number }>;

  const nodesMap = new Map<string, GraphNode>();
  for (const entity of entityRows) {
    const id = String(entity.id);
    nodesMap.set(id, {
      id,
      label: entity.name,
      kind: entity.kind,
    });
  }

  // Step 2: collect edges from relations table.
  const relationRows = db
    .prepare<[], {
      src_entity: number | null;
      dst_entity: number | null;
      kind: string;
      file_id: number;
    }>(
      `SELECT src_entity, dst_entity, kind, file_id FROM relations WHERE src_entity IS NOT NULL AND dst_entity IS NOT NULL`,
    )
    .all() as Array<{
      src_entity: number | null;
      dst_entity: number | null;
      kind: string;
      file_id: number;
    }>;

  const edgeSet = new Set<string>();
  const edges: GraphEdge[] = [];

  for (const rel of relationRows) {
    if (rel.src_entity === null || rel.dst_entity === null) continue;
    const from = String(rel.src_entity);
    const to = String(rel.dst_entity);
    const kind = rel.kind as EdgeKind;

    const key = `${from}|${kind}|${to}`;
    if (edgeSet.has(key)) continue;
    edgeSet.add(key);

    edges.push({ from, to, kind, weight: 1 });
  }

  // Step 3: synthesise references edges from WX-ID-DEF ↔ WX-ID-REF findings.
  // We collect all WX-WRAPPER findings (id claimers) and WX-ID-REF findings (id consumers).
  const wrapperFindings = db
    .prepare<[], { file_id: number; data_json: string }>(
      `SELECT file_id, data_json FROM findings WHERE rule = 'WX-WRAPPER'`,
    )
    .all() as Array<{ file_id: number; data_json: string }>;

  // Collect claimed ids per file from WX-WRAPPER files.
  const idClaimers = new Map<number, string[]>(); // file_id → claimed ids
  for (const wf of wrapperFindings) {
    const path = filePath(db, wf.file_id);
    try {
      const source = require('node:fs').readFileSync(path, 'utf-8');
      const ids = extractIdsFromSource(source);
      idClaimers.set(wf.file_id, ids);
    } catch {
      // File may have moved.
    }
  }

  // Collect WX-ID-REF findings.
  const idRefFindings = db
    .prepare<[], { file_id: number; snippet: string }>(
      `SELECT file_id, snippet FROM findings WHERE rule = 'WX-ID-REF'`,
    )
    .all() as Array<{ file_id: number; snippet: string }>;

  for (const ref of idRefFindings) {
    const refId = extractIdFromSnippet(ref.snippet);
    if (!refId) continue;

    // Find the file that claims this id.
    for (const [fileId, ids] of idClaimers.entries()) {
      if (ids.includes(refId)) {
        const from = String(fileId);
        const to = String(ref.file_id);
        const key = `${from}|references|${to}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ from, to, kind: 'references', weight: 1 });

          // Also add nodes if not already present.
          if (!nodesMap.has(from)) {
            nodesMap.set(from, { id: from, label: `entity:${from}`, kind: 'view' });
          }
          if (!nodesMap.has(to)) {
            nodesMap.set(to, { id: to, label: `file:${to}`, kind: 'file' });
          }
        }
        break;
      }
    }
  }

  // Step 4: sort nodes by id asc.
  const nodes = [...nodesMap.values()].sort((a, b) => a.id.localeCompare(b.id));

  // Step 5: sort edges by (from, kind, to) asc.
  edges.sort((a, b) => {
    if (a.from !== b.from) return a.from.localeCompare(b.from);
    if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
    return a.to.localeCompare(b.to);
  });

  // Step 6: apply --around BFS filter.
  if (opts.around) {
    const startId = opts.around;
    const reachable = bfsSubgraph(edges, startId, opts.depth ?? 3);
    const filteredNodes = nodes.filter((n) => reachable.has(n.id));
    const filteredEdges = edges.filter((e) => reachable.has(e.from) && reachable.has(e.to));
    return {
      nodes: filteredNodes,
      edges: filteredEdges,
      // Fixed timestamp for snapshot stability per spec §9.
      generatedAt: '1970-01-01T00:00:00.000Z',
    };
  }

  return {
    nodes,
    edges,
    // Fixed timestamp for snapshot stability per spec §9.
    generatedAt: '1970-01-01T00:00:00.000Z',
  };
}
