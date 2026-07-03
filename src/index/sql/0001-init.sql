-- M1 Index Store DDL
-- Frozen per docs/archive/dewebix-m1/spec.md §3.3
-- Extensions land as migration 0002+, 0003+, etc.

CREATE TABLE IF NOT EXISTS files (
  id         INTEGER PRIMARY KEY,
  path       TEXT    NOT NULL UNIQUE,
  hash       TEXT    NOT NULL,
  lang       TEXT    NOT NULL,
  loc        INTEGER NOT NULL DEFAULT 0,
  scanned_at TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_files_path ON files(path);

CREATE TABLE IF NOT EXISTS entities (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT    NOT NULL,      -- 'view'|'widget_id'|'collection'|'style_rule'|'event_handler'|'jet_view'
  name        TEXT    NOT NULL,
  file_id     INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  span_start  INTEGER NOT NULL,
  span_end    INTEGER NOT NULL,
  data_json   TEXT    NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_entities_file_id ON entities(file_id);
CREATE INDEX IF NOT EXISTS idx_entities_kind    ON entities(kind);

CREATE TABLE IF NOT EXISTS relations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  src_entity  INTEGER           REFERENCES entities(id) ON DELETE CASCADE,
  dst_entity  INTEGER           REFERENCES entities(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL,  -- 'defines'|'references'|'contains'
  file_id     INTEGER           REFERENCES files(id) ON DELETE CASCADE,
  span_start  INTEGER NOT NULL,
  span_end    INTEGER NOT NULL,
  data_json   TEXT    NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_relations_src ON relations(src_entity);
CREATE INDEX IF NOT EXISTS idx_relations_dst ON relations(dst_entity);

CREATE TABLE IF NOT EXISTS findings (
  finding_id  TEXT    PRIMARY KEY,  -- stable hash per §9.4
  rule       TEXT    NOT NULL,
  file_id    INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  span_start INTEGER NOT NULL,
  span_end   INTEGER NOT NULL,
  entity_id  INTEGER           REFERENCES entities(id) ON DELETE SET NULL,
  risk       INTEGER NOT NULL DEFAULT 0,
  confidence TEXT    NOT NULL,     -- 'low'|'medium'|'high'
  data_json  TEXT    NOT NULL DEFAULT '{}',
  snippet    TEXT    NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_findings_file_id ON findings(file_id);
CREATE INDEX IF NOT EXISTS idx_findings_rule    ON findings(rule);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
