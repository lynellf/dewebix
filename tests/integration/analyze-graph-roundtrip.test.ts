/**
 * Integration test: sweep → graph analyzer on corpus (wrappers + styles fixtures).
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.3
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';
import { openStore } from '../../src/index/store.js';
import { buildGraph } from '../../src/analyzers/graph.js';
import { exportJson } from '../../src/analyzers/exporters/json.js';
import { exportDot } from '../../src/analyzers/exporters/dot.js';
import { exportMermaid } from '../../src/analyzers/exporters/mermaid.js';

describe('analyze-graph-roundtrip', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database;

  beforeAll(async () => { await initStore(); });
  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-graph-'));

    // Create wrapper file with id: 'orders'.
    const wrapperPath = join(tmpDir, 'registry-leaky-wrapper.jsx');
    writeFileSync(
      wrapperPath,
      `import { useEffect, useRef } from 'react';
export function OrdersGrid() {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'orders', container: ref.current, rows: [] }), []);
  return <div ref={ref} />;
}`,
    );

    // Create consumer file with $$('orders').
    const consumerPath = join(tmpDir, 'orders-consumer.jsx');
    writeFileSync(
      consumerPath,
      `import { $$ } from 'webix';
export const values = $$('orders').getValues();`,
    );

    dbPath = join(tmpDir, '.dewebix', 'index.db');
    db = openStore(dbPath);

    // Insert files.
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(wrapperPath, `hash-${wrapperPath}`, 'jsx', new Date().toISOString());
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(consumerPath, `hash-${consumerPath}`, 'jsx', new Date().toISOString());

    const wrapperFileRow = db.prepare(`SELECT id FROM files WHERE path = ?`).get(wrapperPath) as { id: number };
    const consumerFileRow = db.prepare(`SELECT id FROM files WHERE path = ?`).get(consumerPath) as { id: number };

    // Insert entities.
    db.prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json) VALUES (?, ?, ?, 0, 100, '{}')`,
    ).run('view', 'OrdersGrid', wrapperFileRow.id);
    db.prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json) VALUES (?, ?, ?, 0, 100, '{}')`,
    ).run('view', 'Consumer', consumerFileRow.id);

    // Insert WX-WRAPPER finding.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 200, ?, 0, 'medium', ?, ?)`,
    ).run('WX-WRAPPER:registry-leaky-wrapper:abc', 'WX-WRAPPER', wrapperFileRow.id, null,
      JSON.stringify({ componentName: 'OrdersGrid', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 }),
      '');

    // Insert WX-ID-REF finding in consumer.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
    ).run('WX-ID-REF:orders-consumer:abc', 'WX-ID-REF', consumerFileRow.id, null,
      JSON.stringify({ dynamic: false, members: ['getValues'] }),
      "$$('orders').getValues()");
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('buildGraph returns edges.length > 0 (synthesised references edge)', () => {
    const g = buildGraph(db);
    expect(g.edges.length).toBeGreaterThan(0);
  });

  it('exportJson round-trips to deep-equal graph', () => {
    const g = buildGraph(db);
    const exported = exportJson(g);
    const parsed = JSON.parse(exported);
    expect(parsed).toEqual(g);
  });

  it('exportDot first line is "digraph TypedGraph {"', () => {
    const g = buildGraph(db);
    const output = exportDot(g);
    expect(output.split('\n')[0]).toBe('digraph TypedGraph {');
  });

  it('exportMermaid first line is "flowchart LR"', () => {
    const g = buildGraph(db);
    const output = exportMermaid(g);
    expect(output.split('\n')[0]).toBe('flowchart LR');
  });
});
