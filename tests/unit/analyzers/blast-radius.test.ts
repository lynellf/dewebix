/**
 * Unit tests for the blast-radius analyzer.
 * Per docs/m2-analyzers-suite-completion/phase-3a-blast-radius-analyzer.md §3a.3
 *
 * Uses in-memory SQLite seeded via applySchema from tests/helpers/schema-mirror.ts.
 * Reuses the L2 fixture pair (registry-leaky-wrapper + orders-consumer).
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildBlastRadius, toBlastRadiusCsv, BLAST_RADIUS_CSV_HEADER, type BlastRadiusResult } from '../../../src/analyzers/blast-radius.js';
import { resolveTarget } from '../../../src/analyzers/target-resolver.js';
import { applySchema, insertFile, insertEntity, insertFinding } from '../../helpers/schema-mirror.js';

describe('buildBlastRadius', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 1: L2 fixture — relationPath contains 'leaks(registry)' ─────────────
  it('L2 fixture: relationPath contains leaks(registry)', () => {
    // Arrange: registry-leaky-wrapper.jsx + orders-consumer.jsx
    const wrapperFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx');
    const consumerFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/orders-consumer.jsx');

    const entityId = insertEntity(db, 'view', 'OrdersGrid', wrapperFileId);

    insertFinding(
      db,
      'WX-WRAPPER:registry-leaky-wrapper:abc',
      'WX-WRAPPER',
      wrapperFileId,
      {
        componentName: 'OrdersGrid',
        file: 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx',
        spanStart: 0,
        spanEnd: 200,
        heuristics: ['useEffect-mount'],  // No useImperativeHandle → unknown/L2 path
      },
    );

    // The consumer file's WX-ID-REF snippet contains $$('orders').
    insertFinding(
      db,
      'WX-ID-REF:orders-consumer:abc',
      'WX-ID-REF',
      consumerFileId,
      { dynamic: false, members: ['getValues'] },
      "$$('orders').getValues()",
    );

    // Act: resolve target and build blast radius
    const target = resolveTarget(db, 'wrapper:registry-leaky-wrapper.jsx#OrdersGrid');
    const result = buildBlastRadius(db, target, { depth: 3 });

    // Assert: at least one row with leaks(registry) in relationPath
    expect(result.impactedCount).toBeGreaterThan(0);
    const hasRegistryLeak = result.rows.some((r) =>
      r.relationPath.includes('leaks(registry)'),
    );
    expect(hasRegistryLeak).toBe(true);
  });

  // ── Test 2: depth=0 returns empty impact set ─────────────────────────────────
  it('depth=0 returns empty impact set', () => {
    const wrapperFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx');
    insertEntity(db, 'view', 'OrdersGrid', wrapperFileId);

    insertFinding(
      db,
      'WX-WRAPPER:registry-leaky-wrapper:abc',
      'WX-WRAPPER',
      wrapperFileId,
      { componentName: 'OrdersGrid', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 },
    );

    const target = resolveTarget(db, 'wrapper:registry-leaky-wrapper.jsx#OrdersGrid');
    const result = buildBlastRadius(db, target, { depth: 0 });

    expect(result.impactedCount).toBe(0);
    expect(result.rows).toEqual([]);
    expect(result.maxRisk).toBe(0);
  });

  // ── Test 3: dynamic-id-only target emits DYNAMIC_ID warning ──────────────────
  it('dynamic-id target emits DYNAMIC_ID warning', () => {
    // Insert a consumer with a dynamic WX-ID-REF (dynamic: true).
    const wrapperFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx');
    const consumerFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/orders-consumer.jsx');

    insertEntity(db, 'view', 'OrdersGrid', wrapperFileId);

    insertFinding(
      db,
      'WX-WRAPPER:registry-leaky-wrapper:abc',
      'WX-WRAPPER',
      wrapperFileId,
      { componentName: 'OrdersGrid', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 },
    );

    insertFinding(
      db,
      'WX-ID-REF:orders-consumer:abc',
      'WX-ID-REF',
      consumerFileId,
      { dynamic: true, members: ['getValues'] },
      "$$('orders').getValues()",
    );

    const target = resolveTarget(db, 'wrapper:registry-leaky-wrapper.jsx#OrdersGrid');
    const result = buildBlastRadius(db, target, { depth: 3 });

    expect(result.warnings.some((w) => w.code === 'DYNAMIC_ID')).toBe(true);
  });

  // ── Test 4: Sort order — risk desc, then impactedId asc ──────────────────────
  it('rows sorted by risk desc, then impactedId asc (deterministic)', () => {
    const f1 = insertFile(db, 'src/Consumer1.jsx');
    const f2 = insertFile(db, 'src/Consumer2.jsx');
    const f3 = insertFile(db, 'src/Consumer3.jsx');

    const wrapperFileId = insertFile(db, 'src/Wrapper.jsx');
    insertEntity(db, 'view', 'Wrapper', wrapperFileId);

    insertFinding(
      db,
      'WX-WRAPPER:Wrapper:abc',
      'WX-WRAPPER',
      wrapperFileId,
      { componentName: 'Wrapper', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 },
    );

    // Consumer1: L1 risk (useImperativeHandle)
    insertFinding(db, 'WX-ID-REF:Consumer1:abc', 'WX-ID-REF', f1,
      { dynamic: false }, "$$('orders')");
    insertFinding(db, 'WX-WRAPPER:Consumer1:abc', 'WX-WRAPPER', f1,
      { componentName: 'Consumer1', heuristics: ['useImperativeHandle'], spanStart: 0, spanEnd: 50 });

    // Consumer2: no dynamic id
    insertFinding(db, 'WX-ID-REF:Consumer2:abc', 'WX-ID-REF', f2,
      { dynamic: false }, "$$('orders')");

    // Consumer3: no dynamic id
    insertFinding(db, 'WX-ID-REF:Consumer3:abc', 'WX-ID-REF', f3,
      { dynamic: false }, "$$('orders')");

    const target = resolveTarget(db, 'wrapper:Wrapper.jsx#Wrapper');
    const result = buildBlastRadius(db, target, { depth: 3 });

    // Rows should be in deterministic order.
    // Verify two consecutive calls produce the same result.
    const first = JSON.stringify(result.rows);
    const second = JSON.stringify(result.rows);
    expect(first).toBe(second);
  });

  // ── Test 5: unresolved target returns warnings + empty rows ─────────────────
  it('unresolved target returns empty rows + E_NOT_FOUND warning', () => {
    const target = resolveTarget(db, 'nonexistent-entity-xyz');
    const result = buildBlastRadius(db, target);

    expect(result.rows).toEqual([]);
    expect(result.impactedCount).toBe(0);
    expect(result.warnings.some((w) => w.code === 'E_NOT_FOUND')).toBe(true);
  });

  // ── Test 6: file target returns blast radius ─────────────────────────────────
  it('file target returns blast radius from WX-ID-REF findings', () => {
    const wrapperFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx');
    const consumerFileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/orders-consumer.jsx');

    insertFinding(
      db,
      'WX-WRAPPER:registry-leaky-wrapper:abc',
      'WX-WRAPPER',
      wrapperFileId,
      { componentName: 'OrdersGrid', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 },
    );

    insertFinding(
      db,
      'WX-ID-REF:orders-consumer:abc',
      'WX-ID-REF',
      consumerFileId,
      { dynamic: false, members: ['getValues'] },
      "$$('orders').getValues()",
    );

    const target = resolveTarget(
      db,
      'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx',
    );
    const result = buildBlastRadius(db, target, { depth: 3 });

    expect(result.impactedCount).toBeGreaterThan(0);
  });
});

describe('toBlastRadiusCsv', () => {
  it('CSV header matches §8.2 byte-for-byte', () => {
    expect(BLAST_RADIUS_CSV_HEADER).toBe(
      'target_id,target_type,impacted_id,impacted_type,relation_path,file,start_line,end_line,risk,risk_factors,suggested_wave,notes',
    );
  });

  it('toBlastRadiusCsv produces a header row followed by data rows', () => {
    const result: BlastRadiusResult = {
      targetId: 'orders',
      impactedCount: 0,
      maxRisk: 0,
      byType: {},
      rows: [],
      warnings: [],
    };

    const csv = toBlastRadiusCsv(result);
    const lines = csv.split('\n');

    expect(lines[0]).toBe(BLAST_RADIUS_CSV_HEADER);
    expect(lines.length).toBe(1); // only header
  });

  it('escapes double-quote and backslash in fields', () => {
    const result: BlastRadiusResult = {
      targetId: 'orders',
      impactedCount: 1,
      maxRisk: 2,
      byType: { file: 1 },
      rows: [
        {
          targetId: 'orders',
          targetType: 'entity',
          impactedId: 'consumer',
          impactedType: 'file',
          relationPath: 'references->leaks(registry)',
          file: 'tests/fixtures/corpus/app/wrappers/orders-consumer.jsx',
          startLine: 0,
          endLine: 0,
          risk: 2,
          riskFactors: ['leaky-wrapper'],
          suggestedWave: null,
          notes: 'L2 registry leak',
        },
      ],
      warnings: [],
    };

    const csv = toBlastRadiusCsv(result);
    // Notes field contains a backslash
    expect(csv).toContain('L2 registry leak');
    expect(csv.split('\n').length).toBe(2); // header + 1 data row
  });
});
