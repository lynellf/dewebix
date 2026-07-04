/**
 * Unit tests for the proxy endpoint table analyzer.
 * Per docs/m4-unblock/phase-3-full-rule-catalog.md §Test plan
 *
 * Uses in-memory SQLite (`:memory:`) seeded directly via prepared statements —
 * mirrors the pattern in tests/unit/analyzers/wrappers.test.ts.
 * Schema is a byte-equivalent mirror of src/index/sql/0001-init.sql.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { buildEndpointTable, listEndpoints } from '../../../src/analyzers/proxies.js';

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
  lang: string = 'js',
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
 * Insert a WX-PROXY-DEF finding.
 *
 * entity_id is always NULL for proxy findings — proxy names are stored in
 * data_json.name, not in entity_id (which is an INTEGER FK to entities.id).
 */
function insertProxyDefFinding(
  database: Database,
  findingId: string,
  _entityId: string,
  fileId: number,
  dataJson: Record<string, unknown>,
  snippet: string = '',
): void {
  database
    .prepare(
      `INSERT INTO findings
         (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, 'WX-PROXY-DEF', ?, 0, 100, NULL, 0, 'high', ?, ?)`,
    )
    .run(findingId, fileId, JSON.stringify(dataJson), snippet);
}

/**
 * Insert a WX-PROXY-URL finding.
 *
 * entity_id is always NULL for proxy URL findings; the prefix is stored in
 * data_json.prefix.
 */
function insertProxyUrlFinding(
  database: Database,
  findingId: string,
  _entityId: string,
  fileId: number,
  dataJson: Record<string, unknown>,
  snippet: string = '',
): void {
  database
    .prepare(
      `INSERT INTO findings
         (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, 'WX-PROXY-URL', ?, 0, 100, NULL, 0, 'high', ?, ?)`,
    )
    .run(findingId, fileId, JSON.stringify(dataJson), snippet);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('buildEndpointTable', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Positive: load + save + result with verbatim body ─────────────────────
  it('returns endpoints for cachedRest fixture (load + save + result)', () => {
    const fileId = insertFile(db, 'tests/fixtures/corpus/app/proxies/custom-proxy.js');

    insertProxyDefFinding(
      db,
      'WX-PROXY-DEF:custom-proxy:abc',
      'cachedRest',
      fileId,
      {
        name: 'cachedRest',
        hasLoad: true,
        hasSave: true,
        hasResult: true,
        spanStart: 0,
        spanEnd: 500,
        transformBody: `load(view, params) {
    return webix.ajax().headers({ 'X-User': USER_ID }).get('/api/v1/' + params.path);
  }, save(view, data) {
    return webix.ajax().headers({ 'Content-Type': 'application/json' }).put('/api/v1/' + view.id, data);
  }, result(data) {
    return data.items.map(function(it) {
      return { id: it.id, label: it.title };
    });
  }`,
      },
      "webix.proxy.cachedRest = { $proxy: true }",
    );

    const table = buildEndpointTable(db, 'cachedRest');

    expect(table).not.toBeNull();
    expect(table!.name).toBe('cachedRest');
    expect(table!.endpoints).toHaveLength(3);

    // load
    expect(table!.endpoints[0]).toMatchObject({
      operation: 'load',
      method: 'GET',
      url: '',
      transformBody: table!.endpoints[0].transformBody, // verbatim body present
    });
    expect(typeof table!.endpoints[0].transformBody).toBe('string');
    expect(table!.endpoints[0].transformBody).toContain('webix.ajax()');

    // save
    expect(table!.endpoints[1]).toMatchObject({
      operation: 'save',
      method: 'POST',
      url: '',
    });

    // result
    expect(table!.endpoints[2]).toMatchObject({
      operation: 'result',
      method: null,
      url: '',
    });

    // generatedAt is a valid ISO timestamp
    expect(new Date(table!.generatedAt).toISOString()).toBe(table!.generatedAt);
  });

  // ── Positive: load only ───────────────────────────────────────────────────
  it('returns single load endpoint when only load is present', () => {
    const fileId = insertFile(db, 'src/proxies/simple.js');

    insertProxyDefFinding(
      db,
      'WX-PROXY-DEF:simple:abc',
      'simpleRest',
      fileId,
      {
        name: 'simpleRest',
        hasLoad: true,
        hasSave: false,
        hasResult: false,
        spanStart: 0,
        spanEnd: 50,
        transformBody: 'load(view) { return view; }',
      },
      "webix.proxy.simpleRest = { $proxy: true }",
    );

    const table = buildEndpointTable(db, 'simpleRest');

    expect(table).not.toBeNull();
    expect(table!.endpoints).toHaveLength(1);
    expect(table!.endpoints[0]).toMatchObject({
      operation: 'load',
      method: 'GET',
      url: '',
    });
  });

  // ── Positive: with WX-PROXY-URL providing URL ──────────────────────────────
  it('populates URL from WX-PROXY-URL findings', () => {
    const fileId = insertFile(db, 'src/proxies/rest.js');

    insertProxyDefFinding(
      db,
      'WX-PROXY-DEF:rest:abc',
      'ordersProxy',
      fileId,
      {
        name: 'ordersProxy',
        hasLoad: true,
        hasSave: false,
        hasResult: false,
        spanStart: 0,
        spanEnd: 80,
      },
      "webix.proxy.ordersProxy = { $proxy: true }",
    );

    insertProxyUrlFinding(
      db,
      'WX-PROXY-URL:ordersProxy:abc',
      'ordersProxy',
      fileId,
      { prefix: 'ordersProxy', target: '/api/orders', context: 'load' },
      'rest::/api/orders',
    );

    const table = buildEndpointTable(db, 'ordersProxy');

    expect(table).not.toBeNull();
    expect(table!.endpoints[0].url).toBe('/api/orders');
    expect(table!.endpoints[0].method).toBe('GET');
  });

  // ── Negative: no such proxy ────────────────────────────────────────────────
  it('returns null for an unknown proxy name', () => {
    const result = buildEndpointTable(db, 'nonexistent');
    expect(result).toBeNull();
  });

  // ── Negative: WX-PROXY-DEF data_json unparseable ───────────────────────────
  it('returns null when WX-PROXY-DEF data_json is unparseable', () => {
    const fileId = insertFile(db, 'src/bad.js');
    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, 'WX-PROXY-DEF', ?, 0, 100, NULL, 0, 'high', ?, '')`,
    ).run('WX-PROXY-DEF:bad:abc', fileId, 'not valid json {{{');

    const result = buildEndpointTable(db, 'cachedRest');
    expect(result).toBeNull();
  });

  // ── Edge: transformBody is null ───────────────────────────────────────────
  it('returns null method for result operation', () => {
    const fileId = insertFile(db, 'src/result.js');

    insertProxyDefFinding(
      db,
      'WX-PROXY-DEF:result:abc',
      'resultProxy',
      fileId,
      {
        name: 'resultProxy',
        hasLoad: false,
        hasSave: false,
        hasResult: true,
        spanStart: 0,
        spanEnd: 50,
      },
      "webix.proxy.resultProxy = { $proxy: true }",
    );

    const table = buildEndpointTable(db, 'resultProxy');

    expect(table).not.toBeNull();
    expect(table!.endpoints).toHaveLength(1);
    expect(table!.endpoints[0].operation).toBe('result');
    expect(table!.endpoints[0].method).toBeNull();
    expect(table!.endpoints[0].transformBody).toBeNull();
  });
});

describe('listEndpoints', () => {
  let db: Database;

  beforeAll(async () => { await initSqlJsSync(); });
  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => {
    db.close();
  });

  // ── Positive: multiple proxies, sorted alphabetically ─────────────────────
  it('returns all proxies sorted by name', () => {
    const f1 = insertFile(db, 'src/p1.js');
    const f2 = insertFile(db, 'src/p2.js');
    const f3 = insertFile(db, 'src/p3.js');

    insertProxyDefFinding(
      db, 'f1', 'zProxy', f1,
      { name: 'zProxy', hasLoad: true, hasSave: false, hasResult: false, spanStart: 0, spanEnd: 50 },
    );
    insertProxyDefFinding(
      db, 'f2', 'alphaProxy', f2,
      { name: 'alphaProxy', hasLoad: true, hasSave: false, hasResult: false, spanStart: 0, spanEnd: 50 },
    );
    insertProxyDefFinding(
      db, 'f3', 'mProxy', f3,
      { name: 'mProxy', hasLoad: true, hasSave: false, hasResult: false, spanStart: 0, spanEnd: 50 },
    );

    const tables = listEndpoints(db);

    expect(tables).toHaveLength(3);
    expect(tables.map((t) => t.name)).toEqual(['alphaProxy', 'mProxy', 'zProxy']);
  });

  // ── Negative: empty index ──────────────────────────────────────────────────
  it('returns empty array when no WX-PROXY-DEF findings exist', () => {
    const result = listEndpoints(db);
    expect(result).toEqual([]);
  });

  // ── Edge: one proxy with load + save ──────────────────────────────────────
  it('returns a table with multiple operations for one proxy', () => {
    const fileId = insertFile(db, 'src/multi.js');

    insertProxyDefFinding(
      db,
      'WX-PROXY-DEF:multi:abc',
      'multiProxy',
      fileId,
      {
        name: 'multiProxy',
        hasLoad: true,
        hasSave: true,
        hasResult: false,
        spanStart: 0,
        spanEnd: 100,
        transformBody: 'load(view) {}, save(view, data) {}',
      },
      "webix.proxy.multiProxy = { $proxy: true }",
    );

    const tables = listEndpoints(db);

    expect(tables).toHaveLength(1);
    expect(tables[0].name).toBe('multiProxy');
    expect(tables[0].endpoints).toHaveLength(2);
    expect(tables[0].endpoints.map((e) => e.operation)).toEqual(['load', 'save']);
    expect(tables[0].endpoints.map((e) => e.method)).toEqual(['GET', 'POST']);
  });
});
