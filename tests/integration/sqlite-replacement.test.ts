/**
 * Acceptance test: sql.js (WASM SQLite) replaces better-sqlite3.
 *
 * Verifies:
 * - sql.js loads and initialises without node-gyp / native compilation.
 * - The SQLite adapter correctly creates a database, runs migrations,
 *   persists to disk on close, and re-opens existing data.
 * - FOREIGN KEY constraints are enforced (same as the cascade test).
 * - The WAL pragma is absent (WASM SQLite does not support WAL mode).
 *
 * This test mirrors the cascade.test.ts behaviour to confirm the adapter
 * handles the same schema and constraints.
 *
 * @see docs/sqlite-replacement/plan.md Phase 4 / Acceptance criterion 10
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore, initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';

beforeAll(async () => {
  await initStore();
});

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-sqlite-replacement-test-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('sql.js adapter acceptance', () => {
  it('creates a fresh DB with schema_version set', () => {
    const dbPath = join(tmpDir, 'index.db');
    const db = openStore(dbPath);

    const row = db
      .prepare<[], { value: string }>(
        "SELECT value FROM meta WHERE key = 'schema_version'",
      )
      .get();
    expect(row?.value).toBe('1');

    db.close();
  });

  it('persists data across close and re-open', () => {
    const dbPath = join(tmpDir, 'index.db');

    const db1 = openStore(dbPath);
    db1
      .prepare(`INSERT INTO files (path, hash, lang, loc, scanned_at) VALUES (?, ?, ?, ?, ?)`)
      .run('/src/App.jsx', 'abc123', 'jsx', 50, new Date().toISOString());
    db1.close();

    const db2 = openStore(dbPath);
    const rows = db2
      .prepare<[string], { path: string }>(
        `SELECT path FROM files WHERE path = ?`,
      )
      .all('/src/App.jsx');
    expect(rows).toHaveLength(1);
    db2.close();
  });

  it('enforces foreign key constraints', () => {
    const dbPath = join(tmpDir, 'fk-test.db');
    const db = openStore(dbPath);

    // Attempt to insert an entity referencing a non-existent file — should fail.
    expect(() => {
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'Test', 999, 0, 100, '{}');
    }).toThrow();

    db.close();
  });

  it('does not use WAL journal mode (WASM SQLite limitation)', () => {
    const dbPath = join(tmpDir, 'journal-mode-test.db');
    const db = openStore(dbPath);
    const journalMode = db.pragma('journal_mode', { simple: true }) as string;
    // sql.js does not support WAL; the CLI uses the default DELETE mode.
    expect(journalMode).not.toBe('wal');
    db.close();
  });

  it('cascades file deletion to entities (same as cascade.test.ts)', () => {
    const dbPath = join(tmpDir, 'cascade-test.db');
    const db = openStore(dbPath);

    // Insert a file.
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('/src/Widget.jsx', 'xyz', 'jsx', 20, new Date().toISOString());

    // Retrieve its ID.
    const fileRow = db
      .prepare<[string], { id: number }>(
        `SELECT id FROM files WHERE path = ?`,
      )
      .get('/src/Widget.jsx') as { id: number } | undefined;
    expect(fileRow).toBeDefined();

    // Insert an entity linked to that file.
    db.prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('view', 'MyWidget', fileRow!.id, 0, 100, '{}');

    // Delete the file — entity should be cascade-deleted.
    db.prepare(`DELETE FROM files WHERE path = ?`).run('/src/Widget.jsx');

    const remaining = db
      .prepare<[string], { id: number }>(
        `SELECT id FROM entities WHERE name = ?`,
      )
      .all('MyWidget');
    expect(remaining).toHaveLength(0);

    db.close();
  });
});
