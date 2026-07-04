/**
 * Unit tests for the risk analyzer.
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.4
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildRiskForFile, buildRiskForEntity } from '../../../src/analyzers/risk.js';
import { applySchema, insertFile, insertEntity, insertFinding } from '../../helpers/schema-mirror.js';

describe('buildRiskForFile', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  it('returns 0 score for empty file', () => {
    const fileId = insertFile(db, 'src/Empty.jsx');
    // No findings.

    const result = buildRiskForFile(db, 'src/Empty.jsx');
    expect(result.fileRisk).not.toBeNull();
    expect(result.fileRisk!.fileRiskScore).toBe(0);
    expect(result.fileRisk!.fileRiskLevel).toBe('low');
  });

  it('returns non-zero score for L2 fixture file', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx');

    insertFinding(
      db,
      'WX-WRAPPER:registry-leaky-wrapper:abc',
      'WX-WRAPPER',
      fileId,
      { componentName: 'OrdersGrid', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 200 },
    );
    insertFinding(
      db,
      'WX-LAYOUT:registry-leaky-wrapper:abc',
      'WX-LAYOUT',
      fileId,
      { layoutType: 'rows', childCount: 3, spanStart: 0, spanEnd: 200 },
    );
    insertFinding(
      db,
      'WX-ID-REF:registry-leaky-wrapper:abc',
      'WX-ID-REF',
      fileId,
      { dynamic: false },
    );

    const result = buildRiskForFile(db, 'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx');
    expect(result.fileRisk).not.toBeNull();
    expect(result.fileRisk!.fileRiskScore).toBeGreaterThan(0);
  });

  it('returns null for non-existent file', () => {
    const result = buildRiskForFile(db, 'nonexistent/file.jsx');
    expect(result.fileRisk).toBeNull();
  });
});

describe('buildRiskForEntity', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  it('returns factor tokens when entity has WX-WRAPPER findings', () => {
    const fileId = insertFile(db, 'src/Wrapper.jsx');
    const entityId = insertEntity(db, 'view', 'Wrapper', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:Wrapper:abc',
      'WX-WRAPPER',
      fileId,
      { componentName: 'Wrapper', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 100 },
    );

    insertFinding(
      db,
      'WX-CSS-SELECTOR:Wrapper:abc',
      'WX-CSS-SELECTOR',
      fileId,
      { selector: '.webix_button' },
    );

    const result = buildRiskForEntity(db, entityId);

    expect(result).not.toBeNull();
    expect(result!.scope).toBe('entity');
    expect(result!.entityRisk).not.toBeNull();
    expect(result!.entityRisk!.score).toBeGreaterThanOrEqual(0);
    // Has CSS internal selector → css-internal token
    expect(result!.entityRisk!.factorTokens).toContain('css-internal');
  });

  it('returns null for non-existent entity', () => {
    const result = buildRiskForEntity(db, 99999);
    expect(result).toBeNull();
  });

  it('L1 wrapper (useImperativeHandle) emits leaky-wrapper token', () => {
    const fileId = insertFile(db, 'src/Leaky.jsx');
    const entityId = insertEntity(db, 'view', 'Leaky', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:Leaky:abc',
      'WX-WRAPPER',
      fileId,
      { componentName: 'Leaky', heuristics: ['useEffect-mount', 'useImperativeHandle'], spanStart: 0, spanEnd: 100 },
    );

    const result = buildRiskForEntity(db, entityId);

    expect(result!.entityRisk!.factorTokens).toContain('leaky-wrapper');
  });
});
