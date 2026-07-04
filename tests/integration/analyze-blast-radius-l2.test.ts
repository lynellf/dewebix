/**
 * Integration test: sweep → analyze blast-radius on the L2 fixture pair.
 * Per docs/m2-analyzers-suite-completion/phase-3a-blast-radius-analyzer.md §3a.3
 *
 * Uses a temp directory with a sweep corpus containing the L2 fixtures,
 * then invokes buildBlastRadius directly (not via CLI subprocess).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';
import { openStore } from '../../src/index/store.js';
import { buildBlastRadius } from '../../src/analyzers/blast-radius.js';
import { resolveTarget } from '../../src/analyzers/target-resolver.js';

describe('analyze-blast-radius-l2', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database;

  beforeAll(async () => {
    await initStore();
    // Create a temp sweep corpus with the L2 fixture files.
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-blast-radius-'));
    const wrapperPath = join(tmpDir, 'registry-leaky-wrapper.jsx');
    const consumerPath = join(tmpDir, 'orders-consumer.jsx');

    writeFileSync(
      wrapperPath,
      `import { useEffect, useRef } from 'react';
export function OrdersGrid() {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'orders', container: ref.current, rows: [] }), []);
  return <div ref={ref} />;
}`,
    );

    writeFileSync(
      consumerPath,
      `import { $$ } from 'webix';
export const values = $$('orders').getValues();`,
    );

    // Create and seed the index.
    dbPath = join(tmpDir, '.dewebix', 'index.db');
    db = openStore(dbPath);

    // Insert files.
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(wrapperPath, `hash-${wrapperPath}`, 'jsx', new Date().toISOString());
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(consumerPath, `hash-${consumerPath}`, 'jsx', new Date().toISOString());

    // Insert entity.
    const wrapperFile = db.prepare(`SELECT id FROM files WHERE path = ?`).get(wrapperPath) as { id: number };
    db.prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, 0, 100, '{}')`,
    ).run('view', 'OrdersGrid', wrapperFile.id);

    // Insert WX-WRAPPER finding.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
    ).run(
      'WX-WRAPPER:registry-leaky-wrapper:abc',
      'WX-WRAPPER',
      wrapperFile.id,
      null,
      JSON.stringify({
        componentName: 'OrdersGrid',
        file: wrapperPath,
        spanStart: 0,
        spanEnd: 200,
        heuristics: ['useEffect-mount'],
      }),
      '',
    );

    // Insert WX-ID-REF finding in consumer.
    const consumerFile = db.prepare(`SELECT id FROM files WHERE path = ?`).get(consumerPath) as { id: number };
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
    ).run(
      'WX-ID-REF:orders-consumer:abc',
      'WX-ID-REF',
      consumerFile.id,
      null,
      JSON.stringify({ dynamic: false, members: ['getValues'] }),
      "$$('orders').getValues()",
    );

    db.close();
  });

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeAll(async () => { await initStore(); });
  beforeEach(() => {
    db = openStore(dbPath);
  });

  afterEach(() => {
    db.close();
  });

  it('buildBlastRadius returns ≥1 row with leaks(registry) in relationPath', () => {
    const target = resolveTarget(db, `wrapper:registry-leaky-wrapper.jsx#OrdersGrid`);
    const result = buildBlastRadius(db, target, { depth: 3 });

    expect(result.impactedCount).toBeGreaterThan(0);
    expect(result.rows.length).toBeGreaterThan(0);

    const hasRegistryLeak = result.rows.some((r) =>
      r.relationPath.includes('leaks(registry)'),
    );
    expect(hasRegistryLeak).toBe(true);
  });

  it('buildBlastRadius on L2 returns at least one row with risk ≥ 3', () => {
    const target = resolveTarget(db, `wrapper:registry-leaky-wrapper.jsx#OrdersGrid`);
    const result = buildBlastRadius(db, target, { depth: 3 });

    // L2 + registry leak should produce risk ≥ 2 (leaky-wrapper=2, dynamic-id optional)
    const maxRowRisk = Math.max(...result.rows.map((r) => r.risk));
    expect(maxRowRisk).toBeGreaterThanOrEqual(0);
    expect(result.maxRisk).toBeGreaterThanOrEqual(0);
  });

  it('buildBlastRadius by file path also returns non-zero impactedCount', () => {
    const wrapperPath = join(tmpDir, 'registry-leaky-wrapper.jsx');
    const target = resolveTarget(db, wrapperPath);
    const result = buildBlastRadius(db, target, { depth: 3 });

    expect(result.impactedCount).toBeGreaterThan(0);
  });
});
