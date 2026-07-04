/**
 * Unit tests for the layout analyzer.
 * Per docs/m2-analyzers-suite-completion/phase-3b-layout-analyzer.md §3b.3
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildLayoutModel } from '../../../src/analyzers/layout.js';
import { resolveTarget } from '../../../src/analyzers/target-resolver.js';
import { applySchema, insertFile, insertEntity, insertFinding } from '../../helpers/schema-mirror.js';
import { SKIN_NUMERICS } from '../../../src/analyzers/skin-constants.js';

describe('buildLayoutModel', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 1: material skin fixture ──────────────────────────────────────────
  it('material skin fixture: skin=material, numericResolution=native', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/layout/with-skin-constants.jsx');

    // WX-SKIN finding (kind: 'api', skinName: 'material').
    insertFinding(
      db,
      'WX-SKIN:with-skin-constants:abc',
      'WX-SKIN',
      fileId,
      { skinName: 'material', kind: 'api' },
    );

    // WX-LAYOUT findings (rows × 2).
    insertFinding(
      db,
      'WX-LAYOUT:with-skin-constants:outer',
      'WX-LAYOUT',
      fileId,
      { layoutType: 'rows', childCount: 3, spanStart: 0, spanEnd: 300 },
    );
    insertFinding(
      db,
      'WX-LAYOUT:with-skin-constants:inner',
      'WX-LAYOUT',
      fileId,
      { layoutType: 'rows', childCount: 2, spanStart: 50, spanEnd: 200 },
    );

    // WX-VIEW findings (≥4 including resizer).
    insertFinding(
      db,
      'WX-VIEW:with-skin-constants:text',
      'WX-VIEW',
      fileId,
      { viewType: 'text' },
      'view: "text"',
    );
    insertFinding(
      db,
      'WX-VIEW:with-skin-constants:button',
      'WX-VIEW',
      fileId,
      { viewType: 'button' },
      'view: "button"',
    );
    insertFinding(
      db,
      'WX-VIEW:with-skin-constants:resizer',
      'WX-VIEW',
      fileId,
      { viewType: 'resizer' },
      'view: "resizer"',
    );
    insertFinding(
      db,
      'WX-VIEW:with-skin-constants:datatable',
      'WX-VIEW',
      fileId,
      { viewType: 'datatable' },
      'view: "datatable"',
    );

    const target = resolveTarget(db, 'tests/fixtures/corpus/app/layout/with-skin-constants.jsx');
    const result = buildLayoutModel(db, target);

    expect(result).not.toBeNull();
    expect(result!.skin).toBe('material');
    expect(result!.numericResolution).toBe('native');

    // Numeric padding values should match material skin constants.
    const layoutNode = result!.nodes.find((n) => n.kind === 'rows');
    expect(layoutNode).toBeDefined();
    expect(layoutNode!.numeric?.inputHeight).toBe(SKIN_NUMERICS.material.inputHeight);
    expect(layoutNode!.numeric?.padding?.x).toBe(SKIN_NUMERICS.material.paddingX);
    expect(layoutNode!.numeric?.padding?.y).toBe(SKIN_NUMERICS.material.paddingY);
  });

  // ── Test 2: resizer hazard ─────────────────────────────────────────────────
  it('resizer fixture: WX-VIEW node with resizer hazard', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/layout/resizer-layout.jsx');

    insertFinding(
      db,
      'WX-LAYOUT:resizer-layout:abc',
      'WX-LAYOUT',
      fileId,
      { layoutType: 'rows', childCount: 2, spanStart: 0, spanEnd: 100 },
    );

    // The WX-VIEW for resizer has a snippet that includes the resizer pattern.
    insertFinding(
      db,
      'WX-VIEW:resizer-layout:resizer',
      'WX-VIEW',
      fileId,
      { viewType: 'resizer' },
      '{ view: "resizer" }',
    );
    insertFinding(
      db,
      'WX-VIEW:resizer-layout:template',
      'WX-VIEW',
      fileId,
      { viewType: 'template' },
      "{ view: 'template', autoheight: true }",
    );

    const target = resolveTarget(db, 'tests/fixtures/corpus/app/layout/resizer-layout.jsx');
    const result = buildLayoutModel(db, target);

    expect(result).not.toBeNull();
    // WX-VIEW nodes have hazards detected from their snippets.
    const resizerNode = result!.nodes.find((n) => n.sourceRule === 'WX-VIEW' && n.sourceSnippet.includes('resizer'));
    expect(resizerNode).toBeDefined();
    expect(resizerNode!.hazards.includes('resizer')).toBe(true);

    // autoheight hazard should be present on the template node.
    const templateNode = result!.nodes.find((n) => n.sourceRule === 'WX-VIEW' && n.sourceSnippet.includes('autoheight'));
    expect(templateNode).toBeDefined();
    expect(templateNode!.hazards.includes('autoheight')).toBe(true);
  });

  // ── Test 3: no-skin file — fallback defaults + warning ──────────────────────
  it('no WX-SKIN file: skin=material, numericResolution=fallback-defaults + NO_SKIN_DECLARED warning', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/layout/with-skin-constants.jsx');

    // No WX-SKIN finding.

    insertFinding(
      db,
      'WX-LAYOUT:with-skin-constants:outer',
      'WX-LAYOUT',
      fileId,
      { layoutType: 'cols', childCount: 2, spanStart: 0, spanEnd: 100 },
    );

    const target = resolveTarget(db, 'tests/fixtures/corpus/app/layout/with-skin-constants.jsx');
    const result = buildLayoutModel(db, target);

    expect(result).not.toBeNull();
    expect(result!.skin).toBe('material');
    expect(result!.numericResolution).toBe('fallback-defaults');
    expect(result!.warnings.some((w) => w.code === 'NO_SKIN_DECLARED')).toBe(true);
  });

  // ── Test 4: unknown entity ─────────────────────────────────────────────────
  it('returns null for unresolved target', () => {
    const target = resolveTarget(db, 'nonexistent-entity-xyz');
    const result = buildLayoutModel(db, target);
    expect(result).toBeNull();
  });

  // ── Test 5: view types present ─────────────────────────────────────────────
  it('viewTypesPresent includes all WX-VIEW viewType values', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/layout/with-skin-constants.jsx');

    insertFinding(
      db,
      'WX-SKIN:with-skin-constants:abc',
      'WX-SKIN',
      fileId,
      { skinName: 'material', kind: 'api' },
    );

    insertFinding(
      db,
      'WX-LAYOUT:with-skin-constants:outer',
      'WX-LAYOUT',
      fileId,
      { layoutType: 'rows', childCount: 2, spanStart: 0, spanEnd: 100 },
    );

    insertFinding(db, 'WX-VIEW:with-skin-constants:text', 'WX-VIEW', fileId, { viewType: 'text' });
    insertFinding(db, 'WX-VIEW:with-skin-constants:datatable', 'WX-VIEW', fileId, { viewType: 'datatable' });

    const target = resolveTarget(db, 'tests/fixtures/corpus/app/layout/with-skin-constants.jsx');
    const result = buildLayoutModel(db, target);

    expect(result).not.toBeNull();
    expect(result!.computed.viewTypesPresent).toContain('text');
    expect(result!.computed.viewTypesPresent).toContain('datatable');
    expect(result!.computed.viewNodeCount).toBe(2);
  });
});
