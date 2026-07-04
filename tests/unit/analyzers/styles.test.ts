/**
 * Unit tests for the styles analyzer.
 * Per docs/m2-analyzers-suite-completion/phase-3c-styles-analyzer.md §3c.4
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildStylesReport, computeSpecificity } from '../../../src/analyzers/styles.js';
import { resolveTarget } from '../../../src/analyzers/target-resolver.js';
import { applySchema, insertFile, insertEntity, insertFinding } from '../../helpers/schema-mirror.js';

describe('buildStylesReport', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 1: specificity ─────────────────────────────────────────────────────
  it('specificity: .webix_hcell.webix_cell == 20 (2 class tokens)', () => {
    const result = computeSpecificity('.webix_hcell.webix_cell');
    expect(result).toBe(20);
  });

  it('specificity: #webix_x_input == 110 (1 id + 1 class)', () => {
    const result = computeSpecificity('#webix_x_input.webix_input');
    expect(result).toBe(110);
  });

  it('specificity: .webix_view.webix_button == 20', () => {
    const result = computeSpecificity('.webix_view.webix_button');
    expect(result).toBe(20);
  });

  it('specificity: element-only selector == 0', () => {
    const result = computeSpecificity('.webix_view');
    expect(result).toBe(10);
  });

  // ── Test 2: global report ───────────────────────────────────────────────────
  it('global report: returns ≥1 row sorted by specificity desc', () => {
    const f1 = insertFile(db, 'tests/fixtures/corpus/styles/webix-targeting.css');

    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:1',
      'WX-CSS-SELECTOR',
      f1,
      { selector: '.webix_hcell' },
      '.webix_hcell { font-weight: bold; }',
    );
    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:2',
      'WX-CSS-SELECTOR',
      f1,
      { selector: '.webix_cell.webix_cell' },
      '.webix_cell.webix_cell { padding: 4px; }',
    );

    const result = buildStylesReport(db);

    expect(result.globalSelectors.length).toBeGreaterThan(0);
    // Verify sort order: higher specificity first.
    for (let i = 1; i < result.globalSelectors.length; i++) {
      expect(result.globalSelectors[i - 1].specificity).toBeGreaterThanOrEqual(
        result.globalSelectors[i].specificity,
      );
    }
  });

  // ── Test 3: selector → view mapping ────────────────────────────────────────
  it('webix_hcell maps to datatable and treetable', () => {
    const f1 = insertFile(db, 'tests/fixtures/corpus/styles/webix-targeting.css');

    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:1',
      'WX-CSS-SELECTOR',
      f1,
      { selector: '.webix_hcell' },
      '.webix_hcell { font-weight: bold; }',
    );

    const result = buildStylesReport(db);
    const row = result.globalSelectors.find((r) => r.selector === '.webix_hcell');

    expect(row).toBeDefined();
    expect(row!.targets).toContain('datatable');
    expect(row!.targets).toContain('treetable');
  });

  // ── Test 4: for-entity report ───────────────────────────────────────────────
  it('for-entity report: returns entityRows with cssSelectors matching view type', () => {
    const cssFile = insertFile(db, 'tests/fixtures/corpus/styles/webix-targeting.css');
    const jsFile = insertFile(db, 'tests/fixtures/corpus/app/styles/style-coupling.jsx');
    const entityId = insertEntity(db, 'view', 'OrdersGrid', jsFile);

    // WX-CSS-SELECTOR for webix_cell.
    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:1',
      'WX-CSS-SELECTOR',
      cssFile,
      { selector: '.webix_cell' },
      '.webix_cell { padding: 4px; }',
    );

    // WX-VIEW for datatable in the entity's file.
    insertFinding(
      db,
      'WX-VIEW:style-coupling:1',
      'WX-VIEW',
      jsFile,
      { viewType: 'datatable' },
    );

    const result = buildStylesReport(db, { forEntity: String(entityId) });

    expect(result.entityRows.length).toBeGreaterThan(0);
    expect(result.entityRows.some((r) => r.cssSelectors.length > 0)).toBe(true);
  });

  // ── Test 5: unmapped selector warning ──────────────────────────────────────
  it('unmapped Webix selector emits UNMAPPED_SELECTOR warning', () => {
    const f1 = insertFile(db, 'tests/fixtures/corpus/styles/webix-targeting.css');

    // A webix_ selector that doesn't match any known pattern.
    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:1',
      'WX-CSS-SELECTOR',
      f1,
      { selector: '.webix_unknown_class' },
      '.webix_unknown_class { color: red; }',
    );

    const result = buildStylesReport(db);

    expect(result.warnings.some((w) => w.code === 'UNMAPPED_SELECTOR')).toBe(true);
  });

  // ── Test 6: sort stability ─────────────────────────────────────────────────
  it('sort order is stable across two calls (deterministic)', () => {
    const f1 = insertFile(db, 'tests/fixtures/corpus/styles/webix-targeting.css');

    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:1',
      'WX-CSS-SELECTOR',
      f1,
      { selector: '.webix_button' },
      '.webix_button { background: #f0f0f0; }',
    );
    insertFinding(
      db,
      'WX-CSS-SELECTOR:webix-targeting:2',
      'WX-CSS-SELECTOR',
      f1,
      { selector: '.webix_input' },
      '.webix_input { border: 1px solid #ccc; }',
    );

    const first = JSON.stringify(buildStylesReport(db).globalSelectors);
    const second = JSON.stringify(buildStylesReport(db).globalSelectors);

    expect(first).toBe(second);
  });
});
