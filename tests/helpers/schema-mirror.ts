/**
 * Shared schema mirror for in-memory SQLite test databases.
 * Must stay byte-equivalent to src/index/sql/0001-init.sql.
 *
 * Extracted from tests/unit/analyzers/wrappers.test.ts per plan §3a.3.
 * Subsequent unit tests (3b/3c/3d/3e) import this helper.
 */

import type Database from 'better-sqlite3';

/** Apply the full index schema to an in-memory database. */
export function applySchema(db: Database.Database): void {
  db.exec(`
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

/** Insert a file row. Returns the new file id. */
export function insertFile(
  db: Database.Database,
  path: string,
  lang: string = 'jsx',
): number {
  const info = db
    .prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at)
       VALUES (?, ?, ?, 0, ?)`,
    )
    .run(path, `hash-${path}`, lang, new Date().toISOString());
  return Number(info.lastInsertRowid);
}

/** Insert an entity row. Returns the new entity id. */
export function insertEntity(
  db: Database.Database,
  kind: string,
  name: string,
  fileId: number,
): number {
  const info = db
    .prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, 0, 100, '{}')`,
    )
    .run(kind, name, fileId);
  return Number(info.lastInsertRowid);
}

/** Insert a finding row. Convenience wrapper that serialises dataJson and provides defaults. */
export function insertFinding(
  db: Database.Database,
  findingId: string,
  rule: string,
  fileId: number,
  dataJson: Record<string, unknown>,
  snippet: string = '',
  entityId: number | null = null,
  risk: number = 0,
): void {
  db.prepare(
    `INSERT INTO findings
       (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
     VALUES (?, ?, ?, 0, 100, ?, ?, 'medium', ?, ?)`,
  ).run(findingId, rule, fileId, entityId, risk, JSON.stringify(dataJson), snippet);
}
