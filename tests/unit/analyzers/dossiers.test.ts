/**
 * Unit tests for the entity dossier builder.
 * Per docs/m4-unblock/phase-3-full-rule-catalog.md §Test plan
 *
 * Uses in-memory SQLite (`:memory:`) seeded directly via prepared statements —
 * mirrors the pattern in tests/unit/analyzers/wrappers.test.ts.
 * Schema is a byte-equivalent mirror of src/index/sql/0001-init.sql.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildDossier } from '../../../src/analyzers/dossiers.js';

// ─── Schema mirror (must stay in sync with src/index/sql/0001-init.sql) ──────

function applySchema(database: Database): void {
  database.exec(`
    CREATE TABLE files (
      id         INTEGER PRIMARY KEY,
      path       TEXT    NOT NULL UNIQUE,
      hash       TEXT    NOT NULL,
      lang       TEXT    NOT NULL,
      loc        INTEGER NOT NULL DEFAULT 0,
      scanned_at TEXT    NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_files_path ON files(path);

    CREATE TABLE entities (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      kind        TEXT    NOT NULL,
      name        TEXT    NOT NULL,
      file_id     INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      span_start  INTEGER NOT NULL,
      span_end    INTEGER NOT NULL,
      data_json   TEXT    NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS idx_entities_file_id ON entities(file_id);
    CREATE INDEX IF NOT EXISTS idx_entities_kind    ON entities(kind);

    CREATE TABLE relations (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      src_entity  INTEGER           REFERENCES entities(id) ON DELETE CASCADE,
      dst_entity  INTEGER           REFERENCES entities(id) ON DELETE CASCADE,
      kind        TEXT    NOT NULL,
      file_id     INTEGER           REFERENCES files(id) ON DELETE CASCADE,
      span_start  INTEGER NOT NULL,
      span_end    INTEGER NOT NULL,
      data_json   TEXT    NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS idx_relations_src ON relations(src_entity);
    CREATE INDEX IF NOT EXISTS idx_relations_dst ON relations(dst_entity);

    CREATE TABLE findings (
      finding_id  TEXT    PRIMARY KEY,
      rule        TEXT    NOT NULL,
      file_id     INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      span_start  INTEGER NOT NULL,
      span_end    INTEGER NOT NULL,
      entity_id   INTEGER           REFERENCES entities(id) ON DELETE SET NULL,
      risk        INTEGER NOT NULL DEFAULT 0,
      confidence  TEXT    NOT NULL,
      data_json   TEXT    NOT NULL DEFAULT '{}',
      snippet     TEXT    NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_findings_file_id ON findings(file_id);
    CREATE INDEX IF NOT EXISTS idx_findings_rule    ON findings(rule);

    CREATE TABLE meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

// ─── Test helpers ─────────────────────────────────────────────────────────────

/** Insert a file row. Returns the new file id. */
function insertFile(
  database: Database,
  path: string,
  lang: string = 'jsx',
): number {
  const info = database
    .prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at)
       VALUES (?, ?, ?, 0, ?)`,
    )
    .run(path, `hash-${path}`, lang, new Date().toISOString());
  return Number(info.lastInsertRowid);
}

/**
 * Insert an entity row.
 * Returns the new entity id.
 */
function insertEntity(
  database: Database,
  kind: string,
  name: string,
  fileId: number,
  spanStart: number = 0,
  spanEnd: number = 100,
): number {
  const info = database
    .prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, ?, ?, '{}')`,
    )
    .run(kind, name, fileId, spanStart, spanEnd);
  return Number(info.lastInsertRowid);
}

/**
 * Insert a finding row.
 * Convenience wrapper that serialises dataJson and provides defaults.
 */
function insertFinding(
  database: Database,
  findingId: string,
  rule: string,
  fileId: number,
  dataJson: Record<string, unknown>,
  snippet: string = '',
  risk: number = 0,
  confidence: string = 'medium',
): void {
  database
    .prepare(
      `INSERT INTO findings
         (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, NULL, ?, ?, ?, ?)`,
    )
    .run(findingId, rule, fileId, risk, confidence, JSON.stringify(dataJson), snippet);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('buildDossier', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 1: Entity with no findings (still structurally valid) ─────────────
  it('returns a structurally valid dossier for an entity with no findings', () => {
    const fileId = insertFile(db, 'src/Empty.jsx');
    const entityId = insertEntity(db, 'view', 'Empty', fileId);

    const dossier = buildDossier(db, entityId);

    expect(dossier).not.toBeNull();
    expect(dossier!.entityId).toBe(String(entityId));
    expect(dossier!.kind).toBe('view');
    expect(dossier!.definingFile.path).toBe('src/Empty.jsx');
    expect(dossier!.identity).toEqual({});
    expect(dossier!.consumedApi).toEqual([]);
    expect(dossier!.events).toEqual([]);
    expect(dossier!.dataLinks).toEqual([]);
    expect(dossier!.styleHooks.configContributed).toEqual([]);
    expect(dossier!.styleHooks.cssSelectors).toEqual([]);
    expect(dossier!.wrapper).toBeNull();
    expect(dossier!.findings).toEqual([]);
    expect(dossier!.ledgerStatus).toBeNull();
  });

  // ── Test 2: Entity with WX-EVENT findings ───────────────────────────────────
  it('populates events from WX-EVENT findings', () => {
    const fileId = insertFile(db, 'src/Events.jsx');
    const entityId = insertEntity(db, 'view', 'Events', fileId);

    insertFinding(
      db,
      'WX-EVENT:Events:abc',
      'WX-EVENT',
      fileId,
      { eventName: 'onChange', handlerName: 'handleChange', spanStart: 10, spanEnd: 50 },
    );
    insertFinding(
      db,
      'WX-EVENT:Events:def',
      'WX-EVENT',
      fileId,
      { eventName: 'onSubmit', handlerName: 'handleSubmit', spanStart: 60, spanEnd: 100 },
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier).not.toBeNull();
    expect(dossier!.events).toHaveLength(2);
    expect(dossier!.events).toContainEqual({
      rule: 'WX-EVENT',
      name: 'onChange',
      spanStart: 10,
      spanEnd: 50,
    });
    expect(dossier!.events).toContainEqual({
      rule: 'WX-EVENT',
      name: 'onSubmit',
      spanStart: 60,
      spanEnd: 100,
    });
  });

  // ── Test 3: Wrapper linkage via WX-WRAPPER finding ──────────────────────────
  it('populates identity.wrapperName from WX-WRAPPER finding', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx');
    const entityId = insertEntity(db, 'view', 'Sealed', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:sealed:abc',
      'WX-WRAPPER',
      fileId,
      {
        componentName: 'Sealed',
        file: 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx',
        spanStart: 0,
        spanEnd: 100,
        heuristics: ['useEffect-mount'],
      },
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier).not.toBeNull();
    expect(dossier!.identity.wrapperName).toBe('Sealed');
  });

  // ── Test 4: WX-VIEW sets identity.viewType ─────────────────────────────────
  it('sets identity.viewType from WX-VIEW finding', () => {
    const fileId = insertFile(db, 'src/MyView.jsx');
    const entityId = insertEntity(db, 'view', 'MyView', fileId);

    insertFinding(
      db,
      'WX-VIEW:MyView:abc',
      'WX-VIEW',
      fileId,
      { viewType: 'datatable' },
      'webix.ui({ view: "datatable" })',
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier).not.toBeNull();
    expect(dossier!.identity.viewType).toBe('datatable');
  });

  // ── Test 5: WX-PROXY-DEF populates dataLinks ───────────────────────────────
  it('populates dataLinks from WX-PROXY-DEF findings', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/proxies/custom-proxy.js');
    const entityId = insertEntity(db, 'collection', 'cachedRest', fileId);

    insertFinding(
      db,
      'WX-PROXY-DEF:proxy:abc',
      'WX-PROXY-DEF',
      fileId,
      {
        name: 'cachedRest',
        hasLoad: true,
        hasSave: true,
        hasResult: true,
        spanStart: 0,
        spanEnd: 500,
      },
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier).not.toBeNull();
    expect(dossier!.dataLinks).toContainEqual({
      proxyName: 'cachedRest',
      endpoints: ['load', 'save', 'result'],
    });
  });

  // ── Test 6: consumedApi from WX-CSS-PROP + WX-SKIN ─────────────────────────
  it('populates consumedApi and styleHooks.configContributed from WX-CSS-PROP/WX-SKIN', () => {
    const fileId = insertFile(db, 'src/Styled.jsx');
    const entityId = insertEntity(db, 'view', 'Styled', fileId);

    insertFinding(
      db,
      'WX-CSS-PROP:styled:abc',
      'WX-CSS-PROP',
      fileId,
      { skinName: 'material', context: 'inline' },
      '$w.config.skin = "material"',
    );
    insertFinding(
      db,
      'WX-SKIN:styled:def',
      'WX-SKIN',
      fileId,
      { skinName: 'compact', kind: 'api' },
      '$w.defineSkin("compact")',
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier).not.toBeNull();
    // consumedApi deduplicates
    expect(dossier!.consumedApi).toHaveLength(2);
    expect(dossier!.styleHooks.configContributed).toContain('material');
    expect(dossier!.styleHooks.configContributed).toContain('compact');
  });

  // ── Test 7: findings summary includes all rules ─────────────────────────────
  it('populates findings summary with all rules present in the file', () => {
    const fileId = insertFile(db, 'src/Mixed.jsx');
    const entityId = insertEntity(db, 'view', 'Mixed', fileId);

    insertFinding(
      db,
      'WX-VIEW:mixed:abc',
      'WX-VIEW',
      fileId,
      { viewType: 'list' },
      '',
      2,
      'high',
    );
    insertFinding(
      db,
      'WX-EVENT:mixed:def',
      'WX-EVENT',
      fileId,
      { eventName: 'onClick', handlerName: 'click', spanStart: 0, spanEnd: 50 },
      '',
      1,
      'medium',
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier!.findings).toHaveLength(2);
    expect(dossier!.findings).toContainEqual(
      expect.objectContaining({ rule: 'WX-VIEW', risk: 2, confidence: 'high' }),
    );
    expect(dossier!.findings).toContainEqual(
      expect.objectContaining({ rule: 'WX-EVENT', risk: 1, confidence: 'medium' }),
    );
  });

  // ── Test 8: ledgerStatus from meta table ───────────────────────────────────
  it('returns ledgerStatus from meta table', () => {
    const fileId = insertFile(db, 'src/Ledger.jsx');
    const entityId = insertEntity(db, 'view', 'Ledger', fileId);

    db.prepare(`INSERT INTO meta (key, value) VALUES (?, ?)`).run(
      'ledger_status',
      'clean',
    );

    const dossier = buildDossier(db, entityId);

    expect(dossier!.ledgerStatus).toBe('clean');
  });

  // ── Test 9: Negative — entity does not exist ───────────────────────────────
  it('returns null for a non-existent entity id', () => {
    const dossier = buildDossier(db, 99999);
    expect(dossier).toBeNull();
  });

  // ── Test 10: Negative — entity exists but file is gone ─────────────────────
  it('returns null when the entity exists but its file row is missing', () => {
    // Disable foreign_keys temporarily so we can insert an entity with a
    // dangling file_id to simulate a file that was deleted after scan.
    db.pragma('foreign_keys = OFF');
    const info = db
      .prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, 0, 100, '{}')`,
      )
      .run('view', 'Orphaned', 9999);
    const orphanId = Number(info.lastInsertRowid);
    db.pragma('foreign_keys = ON');

    const dossier = buildDossier(db, orphanId);
    expect(dossier).toBeNull();
  });

  // ── Test 11: definingFile includes correct spans ───────────────────────────
  it('populates definingFile spanStart/spanEnd from entity row', () => {
    const fileId = insertFile(db, 'src/Spanned.jsx');
    const entityId = insertEntity(db, 'view', 'Spanned', fileId, 42, 157);

    const dossier = buildDossier(db, entityId);

    expect(dossier!.definingFile.spanStart).toBe(42);
    expect(dossier!.definingFile.spanEnd).toBe(157);
  });

  // ── Test 12: all finding rules in one file ─────────────────────────────────
  it('includes findings from all rules across multiple finding rows', () => {
    const fileId = insertFile(db, 'src/Full.jsx');
    const entityId = insertEntity(db, 'view', 'Full', fileId);

    const rules = [
      { rule: 'WX-VIEW', data: { viewType: 'chart' } },
      { rule: 'WX-EVENT', data: { eventName: 'onData', handlerName: 'onData', spanStart: 0, spanEnd: 50 } },
      { rule: 'WX-TEMPLATE', data: { templateBody: '{obj.value}', fields: ['value'], isFunction: false } },
      { rule: 'WX-LAYOUT', data: { layoutType: 'rows', childCount: 2, spanStart: 0, spanEnd: 100 } },
      { rule: 'WX-PROTO', data: { name: 'MyProto', kind: 'proto', spanStart: 0, spanEnd: 50 } },
    ];

    rules.forEach(({ rule, data }, i) => {
      insertFinding(
        db,
        `${rule}:full:${i}`,
        rule,
        fileId,
        data,
      );
    });

    const dossier = buildDossier(db, entityId);

    expect(dossier!.findings).toHaveLength(5);
    expect(dossier!.identity.viewType).toBe('chart');
    expect(dossier!.identity.protoName).toBe('MyProto');
    expect(dossier!.events).toHaveLength(1);
  });
});
