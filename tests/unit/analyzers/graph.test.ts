/**
 * Unit tests for the graph analyzer.
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.3
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildGraph } from '../../../src/analyzers/graph.js';
import { exportJson } from '../../../src/analyzers/exporters/json.js';
import { applySchema, insertFile, insertEntity, insertFinding } from '../../helpers/schema-mirror.js';

describe('buildGraph', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 1: JSON round-trip idempotent ────────────────────────────────────
  it('JSON round-trip: exportJson(g) parses to deep-equal graph', () => {
    const f1 = insertFile(db, 'src/A.jsx');
    const e1 = insertEntity(db, 'view', 'A', f1);
    const f2 = insertFile(db, 'src/B.jsx');
    const e2 = insertEntity(db, 'view', 'B', f2);

    // Add a relation.
    db.prepare(
      `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, ?, 0, 100, '{}')`,
    ).run(e1, e2, 'references', f1);

    const g = buildGraph(db);

    const exported = exportJson(g);
    const parsed = JSON.parse(exported);
    expect(parsed).toEqual(g);
  });

  // ── Test 2: Full graph emission stable across two calls ───────────────────
  it('full graph: JSON.stringify byte-exact across two calls (determinism)', () => {
    const f1 = insertFile(db, 'src/A.jsx');
    insertEntity(db, 'view', 'A', f1);
    const f2 = insertFile(db, 'src/B.jsx');
    insertEntity(db, 'view', 'B', f2);

    const first = JSON.stringify(buildGraph(db));
    const second = JSON.stringify(buildGraph(db));
    expect(first).toBe(second);
  });

  // ── Test 3: --around BFS limit ────────────────────────────────────────────
  it('--around returns subgraph containing start node + 1-hop neighbors', () => {
    const f1 = insertFile(db, 'src/A.jsx');
    const e1 = insertEntity(db, 'view', 'A', f1);
    const f2 = insertFile(db, 'src/B.jsx');
    const e2 = insertEntity(db, 'view', 'B', f2);
    const f3 = insertFile(db, 'src/C.jsx');
    const e3 = insertEntity(db, 'view', 'C', f3);

    // A → B → C chain.
    db.prepare(
      `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, ?, 0, 100, '{}')`,
    ).run(e1, e2, 'references', f1);
    db.prepare(
      `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, ?, 0, 100, '{}')`,
    ).run(e2, e3, 'references', f2);

    // depth=1: only A and B should be in subgraph.
    const subgraph = buildGraph(db, { around: String(e1), depth: 1 });
    const ids = new Set(subgraph.nodes.map((n) => n.id));
    expect(ids.has(String(e1))).toBe(true);
    expect(ids.has(String(e2))).toBe(true);
    expect(ids.has(String(e3))).toBe(false); // C is not reachable in 1 hop.
  });

  // ── Test 4: Empty corpus returns empty graph ───────────────────────────────
  it('empty corpus: returns empty nodes and edges arrays', () => {
    const g = buildGraph(db);
    expect(g.nodes).toEqual([]);
    expect(g.edges).toEqual([]);
  });

  // ── Test 5: No edges reference nodes not in nodes array ───────────────────
  it('edges never reference node IDs not in nodes', () => {
    const f1 = insertFile(db, 'src/A.jsx');
    const e1 = insertEntity(db, 'view', 'A', f1);
    const f2 = insertFile(db, 'src/B.jsx');
    const e2 = insertEntity(db, 'view', 'B', f2);

    db.prepare(
      `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, ?, 0, 100, '{}')`,
    ).run(e1, e2, 'contains', f1);

    const g = buildGraph(db);
    const nodeIds = new Set(g.nodes.map((n) => n.id));
    for (const edge of g.edges) {
      expect(nodeIds.has(edge.from)).toBe(true);
      expect(nodeIds.has(edge.to)).toBe(true);
    }
  });

  // ── Test 6: generatedAt is fixed timestamp ─────────────────────────────────
  it('generatedAt is a fixed timestamp (snapshot stability)', () => {
    const g = buildGraph(db);
    expect(g.generatedAt).toBe('1970-01-01T00:00:00.000Z');
  });
});
