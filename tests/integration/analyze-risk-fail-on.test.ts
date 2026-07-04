/**
 * Integration test: sweep → analyze risk --fail-on gate.
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.4
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';
import { openStore } from '../../src/index/store.js';
import { buildRiskForFile } from '../../src/analyzers/risk.js';

describe('analyze-risk-fail-on', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database;

  beforeAll(async () => { await initStore(); });
  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-risk-'));
    dbPath = join(tmpDir, '.dewebix', 'index.db');
    db = openStore(dbPath);
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('--fail-on 1 on empty file: score 0 → should exit 0 (not tested here, only score)', () => {
    const emptyFilePath = join(tmpDir, 'empty.jsx');
    writeFileSync(emptyFilePath, '');

    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(emptyFilePath, 'hash-empty', 'jsx', new Date().toISOString());

    const result = buildRiskForFile(db, emptyFilePath);
    expect(result.fileRisk).not.toBeNull();
    expect(result.fileRisk!.fileRiskScore).toBe(0);
    // fail-on 1 with score 0 → exit 0 (below threshold)
  });

  it('--fail-on 1 on L2 fixture: score > 0 → should exit 1 (threshold met)', () => {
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

    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(wrapperPath, `hash-${wrapperPath}`, 'jsx', new Date().toISOString());

    const fileRow = db.prepare(`SELECT id FROM files WHERE path = ?`).get(wrapperPath) as { id: number };

    // Insert WX-WRAPPER finding.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 200, ?, 0, 'medium', ?, ?)`,
    ).run('WX-WRAPPER:registry-leaky-wrapper:abc', 'WX-WRAPPER', fileRow.id, null,
      JSON.stringify({ componentName: 'OrdersGrid', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 }),
      '');

    // Insert WX-LAYOUT finding.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 200, ?, 0, 'medium', ?, ?)`,
    ).run('WX-LAYOUT:registry-leaky-wrapper:abc', 'WX-LAYOUT', fileRow.id, null,
      JSON.stringify({ layoutType: 'rows', childCount: 3, spanStart: 0, spanEnd: 200 }),
      '');

    // Insert WX-ID-REF findings.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
    ).run('WX-ID-REF:registry-leaky-wrapper:abc', 'WX-ID-REF', fileRow.id, null,
      JSON.stringify({ dynamic: false, members: ['getValues'] }),
      "$$('orders').getValues()");

    const result = buildRiskForFile(db, wrapperPath);
    expect(result.fileRisk).not.toBeNull();
    expect(result.fileRisk!.fileRiskScore).toBeGreaterThan(0);
    // With --fail-on 1, score > 0 → exit 1
  });
});
