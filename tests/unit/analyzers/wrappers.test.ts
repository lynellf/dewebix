/**
 * Unit tests for the wrappers L0–L3 classifier.
 * Per docs/m3-analyzers-cli-wiring/phase-2a-wrappers-analyzer.md §Task 2a.3
 *
 * Uses in-memory SQLite (`:memory:`) seeded directly via prepared statements —
 * mirrors the pattern in tests/integration/codemods-context.test.ts.
 * Schema is a byte-equivalent mirror of src/index/sql/0001-init.sql.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';

beforeAll(async () => { await initSqlJsSync(); });
import { classifyOne, classifyAll } from '../../../src/analyzers/wrappers.js';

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
  lang: string = path.endsWith('.jsx') ? 'jsx' : 'js',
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
 *
 * The `kind` should be 'view' (matching the existing EntityKind in the
 * codebase; 'wrapper' does not yet exist in EntityKind — we match by
 * file_id + name in the analyzer).
 */
function insertEntity(
  database: Database,
  kind: string,
  name: string,
  fileId: number,
): number {
  const info = database
    .prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, 0, 100, '{}')`,
    )
    .run(kind, name, fileId);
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
  entityId: number | null = null,
): void {
  database
    .prepare(
      `INSERT INTO findings
         (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, ?)`,
    )
    .run(findingId, rule, fileId, entityId, JSON.stringify(dataJson), snippet);
}

// ─── Test fixtures ────────────────────────────────────────────────────────────

describe('classifyOne', () => {
  let db: Database;

  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 1: Positive — L0 ─────────────────────────────────────────────────
  it('L0: useEffect-mount without useImperativeHandle → level L0, empty blastRadius', () => {
    // Arrange: seed a file + entity + WX-WRAPPER finding (useEffect-mount only).
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx');
    const entityId = insertEntity(db, 'view', 'Sealed', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx:abc',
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

    // Act
    const result = classifyOne(db, entityId);

    // Assert
    expect(result).not.toBeNull();
    expect(result!.level).toBe('L0');
    expect(result!.hazards).toEqual([]);
    expect(result!.blastRadius).toEqual([]);
    expect(result!.externalContract.props).toEqual([]);
    expect(result!.externalContract.callbacks).toEqual([]);
  });

  // ── Test 2: Positive — L1 ─────────────────────────────────────────────────
  it('L1: useImperativeHandle heuristic → level L1 with useImperativeHandle-exposure hazard', () => {
    const fileId = insertFile(
      db,
      'tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx',
    );
    const entityId = insertEntity(db, 'view', 'Leaky', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx:abc',
      'WX-WRAPPER',
      fileId,
      {
        componentName: 'Leaky',
        file: 'tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx',
        spanStart: 0,
        spanEnd: 200,
        heuristics: ['useEffect-mount', 'useImperativeHandle'],
      },
    );

    const result = classifyOne(db, entityId);

    expect(result).not.toBeNull();
    expect(result!.level).toBe('L1');
    expect(result!.hazards).toContain('useImperativeHandle-exposure');
    expect(result!.blastRadius).toEqual([]);
  });

  // ── Test 3: Positive — L2 (blast radius) ─────────────────────────────────
  it('L2: id claim + external $$ reference → level L2, non-empty blastRadius', () => {
    // Arrange: two files — wrapper (with id: 'orders') and consumer (with $$('orders')).
    const wrapperFileId = insertFile(
      db,
      'tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx',
    );
    const consumerFileId = insertFile(
      db,
      'tests/fixtures/corpus/app/wrappers/orders-consumer.jsx',
    );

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
        heuristics: ['useEffect-mount'],
      },
    );

    // The consumer file's WX-ID-REF snippet contains $$('orders').
    // (The source for orders-consumer.jsx has: export const values = $$('orders').getValues())
    insertFinding(
      db,
      'WX-ID-REF:orders-consumer:abc',
      'WX-ID-REF',
      consumerFileId,
      { dynamic: false, members: ['getValues'] },
      "$$('orders').getValues()",
    );

    const result = classifyOne(db, entityId);

    expect(result).not.toBeNull();
    expect(result!.level).toBe('L2');
    expect(result!.hazards).toContain('registry-leak');
    expect(result!.hazards).toContain('blast-radius');
    expect(result!.blastRadius).toContain(
      'tests/fixtures/corpus/app/wrappers/orders-consumer.jsx',
    );
  });

  // ── Test 4: Negative — no WX-WRAPPER finding ───────────────────────────────
  it('returns null when the entity file has no WX-WRAPPER finding', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx');
    const entityId = insertEntity(db, 'view', 'Sealed', fileId);

    // Seed a WX-VIEW finding but NOT a WX-WRAPPER finding.
    insertFinding(
      db,
      'WX-VIEW:sealed-wrapper:abc',
      'WX-VIEW',
      fileId,
      { viewType: 'some-view' },
    );

    const result = classifyOne(db, entityId);
    expect(result).toBeNull();
  });

  // ── Test 6: Negative — entity does not exist ────────────────────────────────
  it('returns null for a non-existent entity id', () => {
    const result = classifyOne(db, 99999);
    expect(result).toBeNull();
  });

  // ── Test 6b: Negative — unknown heuristics (empty) ─────────────────────────
  it('falls through to L0 when WX-WRAPPER heuristics is empty array', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx');
    const entityId = insertEntity(db, 'view', 'Sealed', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:sealed-wrapper:abc',
      'WX-WRAPPER',
      fileId,
      {
        componentName: 'Sealed',
        file: 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx',
        spanStart: 0,
        spanEnd: 100,
        heuristics: [],
      },
    );

    const result = classifyOne(db, entityId);

    expect(result).not.toBeNull();
    expect(result!.level).toBe('L0');
    expect(result!.hazards).toEqual([]);
  });

  // ── Test 6c: Negative — explicit-cleanup only ───────────────────────────────
  it('falls through to L0 when only explicit-cleanup heuristic is present', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx');
    const entityId = insertEntity(db, 'view', 'Sealed', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:sealed-wrapper:abc',
      'WX-WRAPPER',
      fileId,
      {
        componentName: 'Sealed',
        file: 'tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx',
        spanStart: 0,
        spanEnd: 100,
        heuristics: ['explicit-cleanup'],
      },
    );

    const result = classifyOne(db, entityId);

    expect(result).not.toBeNull();
    expect(result!.level).toBe('L0');
    expect(result!.hazards).toEqual([]);
  });

  // ── L1 takes priority over L2 ──────────────────────────────────────────────
  it('L1 (useImperativeHandle) is returned before L2 even if id is also claimed', () => {
    const fileId = insertFile(
      db,
      'tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx',
    );
    const entityId = insertEntity(db, 'view', 'Leaky', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:instance-leaky:abc',
      'WX-WRAPPER',
      fileId,
      {
        componentName: 'Leaky',
        file: 'tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx',
        spanStart: 0,
        spanEnd: 200,
        // Both useImperativeHandle AND explicit-cleanup → L1 takes priority
        heuristics: ['useEffect-mount', 'useImperativeHandle'],
      },
    );

    const result = classifyOne(db, entityId);

    // L1 is checked before L2 — useImperativeHandle should win
    expect(result!.level).toBe('L1');
    expect(result!.hazards).toContain('useImperativeHandle-exposure');
  });
});

describe('classifyAll', () => {
  let db: Database;

  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Test 5: Negative — empty index ─────────────────────────────────────────
  it('returns empty array when no WX-WRAPPER findings exist', () => {
    const result = classifyAll(db);
    expect(result).toEqual([]);
  });

  // ── Synthetic entity IDs for unmatched wrappers ─────────────────────────────
  it('uses synthetic file:<fileId>:name:<componentName> IDs when no entity row matches', () => {
    const fileId = insertFile(
      db,
      'tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx',
    );

    // No entity row for this file — classifyAll must still return a result.
    insertFinding(
      db,
      'WX-WRAPPER:data-entangled:abc',
      'WX-WRAPPER',
      fileId,
      {
        componentName: 'DataEntangled',
        file: 'tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx',
        spanStart: 0,
        spanEnd: 200,
        heuristics: [],
      },
    );

    const results = classifyAll(db);

    expect(results.length).toBe(1);
    // Synthetic id format: file:<fileId>:name:<componentName>
    expect(results[0].entityId).toBe(`file:${fileId}:name:DataEntangled`);
    // heuristics is empty → L0
    expect(results[0].level).toBe('L0');
  });

  // ── Deterministic sort order ────────────────────────────────────────────────
  it('returns results sorted by entityId lexicographically', () => {
    // Insert files in name-descending order so IDs are 1, 2, 3.
    // After sorting, file:1 comes before file:2 lexicographically, giving
    // Z < A < M → ZWrapper (file:1), AWrapper (file:2), MWrapper (file:3).
    const fZ = insertFile(db, 'src/wrappers/ZWrapper.jsx');
    const fA = insertFile(db, 'src/wrappers/AWrapper.jsx');
    const fM = insertFile(db, 'src/wrappers/MWrapper.jsx');

    // Insert findings in reverse order (M, A, Z) so the unsorted result would be M, A, Z.
    insertFinding(db, 'z', 'WX-WRAPPER', fZ, { componentName: 'ZWrapper', heuristics: [], spanStart: 0, spanEnd: 50 });
    insertFinding(db, 'a', 'WX-WRAPPER', fA, { componentName: 'AWrapper', heuristics: [], spanStart: 0, spanEnd: 50 });
    insertFinding(db, 'm', 'WX-WRAPPER', fM, { componentName: 'MWrapper', heuristics: [], spanStart: 0, spanEnd: 50 });

    const results = classifyAll(db);

    // Expected sorted order: file:1 (Z) < file:2 (A) < file:3 (M) lexicographically.
    expect(results.map((r) => r.entityId)).toEqual([
      `file:${fZ}:name:ZWrapper`,
      `file:${fA}:name:AWrapper`,
      `file:${fM}:name:MWrapper`,
    ]);
  });

  // ── externalContract from WX-EVENT + WX-EVENT-HANDLER ─────────────────────
  it('populates externalContract.props and callbacks from WX-EVENT/WX-EVENT-HANDLER', () => {
    const fileId = insertFile(db, 'src/WrapperWithEvents.jsx');
    insertEntity(db, 'view', 'WrapperWithEvents', fileId);

    insertFinding(
      db,
      'WX-WRAPPER:WrapperWithEvents:abc',
      'WX-WRAPPER',
      fileId,
      { componentName: 'WrapperWithEvents', heuristics: ['useEffect-mount'], spanStart: 0, spanEnd: 50 },
    );

    // WX-EVENT findings → props (handlerName)
    insertFinding(
      db,
      'WX-EVENT:WrapperWithEvents:abc',
      'WX-EVENT',
      fileId,
      { eventName: 'onChange', handlerName: 'handleChange' },
    );
    insertFinding(
      db,
      'WX-EVENT:WrapperWithEvents:def',
      'WX-EVENT',
      fileId,
      { eventName: 'onSubmit', handlerName: 'handleSubmit' },
    );

    // WX-EVENT-HANDLER findings → callbacks (calls[])
    insertFinding(
      db,
      'WX-EVENT-HANDLER:WrapperWithEvents:abc',
      'WX-EVENT-HANDLER',
      fileId,
      { eventName: 'onChange', calls: ['syncToServer', 'validateInput'] },
    );

    const results = classifyAll(db);

    expect(results.length).toBe(1);
    expect(results[0].externalContract.props).toContain('handleChange');
    expect(results[0].externalContract.props).toContain('handleSubmit');
    expect(results[0].externalContract.callbacks).toContain('syncToServer');
    expect(results[0].externalContract.callbacks).toContain('validateInput');
  });
});
