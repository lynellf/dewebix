/**
 * Integration test: sweep → styles analyzer on corpus (CSS fixture).
 * Per docs/m2-analyzers-suite-completion/phase-3c-styles-analyzer.md §3c.4
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';
import { openStore } from '../../src/index/store.js';
import { buildStylesReport } from '../../src/analyzers/styles.js';

describe('analyze-styles-coupling', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database;

  beforeAll(async () => { await initStore(); });
  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-styles-'));

    // Create CSS fixture file.
    const cssPath = join(tmpDir, 'webix-targeting.css');
    writeFileSync(
      cssPath,
      `.webix_view { font-family: sans-serif; }
.webix_hcell { font-weight: bold; }
.webix_cell.webix_cell { padding: 4px; }
.webix_button { background: #f0f0f0; }
.webix_input { border: 1px solid #ccc; }
.webix_layout.webix_layout { display: flex; }`,
    );

    // Create JSX fixture file.
    const jsxPath = join(tmpDir, 'style-coupling.jsx');
    writeFileSync(
      jsxPath,
      `const cfg = {
  view: 'datatable',
  css: { 'my-hcell': true, headerBg: 'red' },
  id: 'orders',
};`,
    );

    dbPath = join(tmpDir, '.dewebix', 'index.db');
    db = openStore(dbPath);

    // Insert CSS file.
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(cssPath, `hash-${cssPath}`, 'css', new Date().toISOString());

    const cssFileRow = db.prepare(`SELECT id FROM files WHERE path = ?`).get(cssPath) as { id: number };

    // Insert WX-CSS-SELECTOR findings for the CSS file.
    const selectors = [
      { id: 'WX-CSS-SELECTOR:1', selector: '.webix_view', snippet: '.webix_view { font-family: sans-serif; }' },
      { id: 'WX-CSS-SELECTOR:2', selector: '.webix_hcell', snippet: '.webix_hcell { font-weight: bold; }' },
      { id: 'WX-CSS-SELECTOR:3', selector: '.webix_cell.webix_cell', snippet: '.webix_cell.webix_cell { padding: 4px; }' },
      { id: 'WX-CSS-SELECTOR:4', selector: '.webix_button', snippet: '.webix_button { background: #f0f0f0; }' },
    ];

    for (const sel of selectors) {
      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
      ).run(sel.id, 'WX-CSS-SELECTOR', cssFileRow.id, null,
        JSON.stringify({ selector: sel.selector }), sel.snippet);
    }
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('buildStylesReport returns ≥1 globalSelector', () => {
    const result = buildStylesReport(db);
    expect(result.globalSelectors.length).toBeGreaterThan(0);
  });

  it('globalSelectors[0].targets includes datatable (from .webix_hcell mapping)', () => {
    const result = buildStylesReport(db);
    const hcellRow = result.globalSelectors.find((r) => r.selector === '.webix_hcell');
    expect(hcellRow).toBeDefined();
    expect(hcellRow!.targets.includes('datatable')).toBe(true);
  });
});
