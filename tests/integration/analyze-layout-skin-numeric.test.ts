/**
 * Integration test: sweep → layout analyzer on with-skin-constants fixture.
 * Per docs/m2-analyzers-suite-completion/phase-3b-layout-analyzer.md §3b.3
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';
import { openStore } from '../../src/index/store.js';
import { buildLayoutModel } from '../../src/analyzers/layout.js';
import { resolveTarget } from '../../src/analyzers/target-resolver.js';
import { SKIN_NUMERICS } from '../../src/analyzers/skin-constants.js';

describe('analyze-layout-skin-numeric', () => {
  let tmpDir: string;
  let fixturePath: string;
  let dbPath: string;
  let db: Database;

  beforeAll(async () => { await initStore(); });
  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-layout-'));
    fixturePath = join(tmpDir, 'with-skin-constants.jsx');

    writeFileSync(
      fixturePath,
      `import { webix } from 'webix';
webix.skin.set('material');

const layoutConfig = {
  rows: [
    { view: 'text', id: 'searchInput', label: 'Search', labelWidth: 80 },
    { view: 'button', id: 'submitBtn', value: 'Submit' },
    { view: 'resizer' },
    {
      id: 'contentArea',
      rows: [
        { view: 'datatable', id: 'dataGrid' },
        { view: 'pager', id: 'dataPager' },
      ],
    },
  ],
};

export default layoutConfig;`,
    );

    dbPath = join(tmpDir, '.dewebix', 'index.db');
    db = openStore(dbPath);

    // Insert file.
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(fixturePath, `hash-${fixturePath}`, 'jsx', new Date().toISOString());

    const fileRow = db.prepare(`SELECT id FROM files WHERE path = ?`).get(fixturePath) as { id: number };

    // WX-SKIN finding.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
    ).run('WX-SKIN:with-skin-constants:abc', 'WX-SKIN', fileRow.id, null,
      JSON.stringify({ skinName: 'material', kind: 'api' }), '');

    // WX-LAYOUT findings.
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 300, ?, 0, 'medium', ?, ?)`,
    ).run('WX-LAYOUT:with-skin-constants:outer', 'WX-LAYOUT', fileRow.id, null,
      JSON.stringify({ layoutType: 'rows', childCount: 3, spanStart: 0, spanEnd: 300 }), '');

    // WX-VIEW findings (including resizer).
    for (const [findingId, viewType, snippet] of [
      ['WX-VIEW:with-skin-constants:text', 'text', 'view: "text"'],
      ['WX-VIEW:with-skin-constants:button', 'button', 'view: "button"'],
      ['WX-VIEW:with-skin-constants:resizer', 'resizer', '{ view: "resizer" }'],
      ['WX-VIEW:with-skin-constants:datatable', 'datatable', 'view: "datatable"'],
    ] as const) {
      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
      ).run(findingId, 'WX-VIEW', fileRow.id, null,
        JSON.stringify({ viewType }), snippet);
    }
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('buildLayoutModel returns numeric padding from material skin', () => {
    // Use the actual tmp path so resolveTarget can find the file.
    const target = resolveTarget(db, fixturePath);
    const result = buildLayoutModel(db, target);

    expect(result).not.toBeNull();
    expect(result!.numericResolution).toBe('native');
    expect(result!.skin).toBe('material');

    // Numeric values should be present.
    const layoutNode = result!.nodes.find((n) => n.kind === 'rows');
    expect(layoutNode).toBeDefined();
    expect(layoutNode!.numeric?.inputHeight).toBe(SKIN_NUMERICS.material.inputHeight);
    expect(layoutNode!.numeric?.padding?.x).toBe(SKIN_NUMERICS.material.paddingX);
    expect(layoutNode!.numeric?.padding?.y).toBe(SKIN_NUMERICS.material.paddingY);
  });

  it('resizer hazard is detected', () => {
    const target = resolveTarget(db, fixturePath);
    const result = buildLayoutModel(db, target);

    expect(result).not.toBeNull();
    expect(result!.nodes.some((n) => n.hazards.includes('resizer'))).toBe(true);
  });
});
