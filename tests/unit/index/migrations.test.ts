import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { migrate } from '../../../src/index/migrations.js';
import { MigrationError } from '../../../src/index/errors.js';
import { openSqlite, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';

beforeAll(() => initSqlJsSync());

let tmpDir: string;

function freshDb(): Database {
  const dbPath = join(tmpDir, `db-${Date.now()}.sqlite`);
  const db = openSqlite(dbPath);
  db.pragma('foreign_keys = ON', { simple: true });
  return db;
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-migrations-test-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('MigrationError', () => {
  it('creates error with code and message', () => {
    const err = new MigrationError('MIGRATION_RUN_FAILED', 'test failure');
    expect(err.code).toBe('MIGRATION_RUN_FAILED');
    expect(err.message).toBe('test failure');
    expect(err.name).toBe('MigrationError');
  });

  it('attaches migrationId', () => {
    const err = new MigrationError('MIGRATION_NOT_FOUND', 'not found', 'my-migration');
    expect(err.migrationId).toBe('my-migration');
  });
});

describe('migrate()', () => {
  it('sets schema_version to 1 after running 0001-init', () => {
    const db = freshDb();
    migrate(db);
    const row = db
      .prepare<[], { value: string }>(
        "SELECT value FROM meta WHERE key = 'schema_version'",
      )
      .get() as { value: string } | undefined;
    expect(row?.value).toBe('1');
    db.close();
  });

  it('records applied_migrations after first run', () => {
    const db = freshDb();
    migrate(db);
    const row = db
      .prepare<[], { value: string }>(
        "SELECT value FROM meta WHERE key = 'applied_migrations'",
      )
      .get() as { value: string } | undefined;
    const applied = JSON.parse(row!.value) as string[];
    expect(applied).toContain('0001-init');
    db.close();
  });

  it('re-running migrate is a no-op (idempotent)', () => {
    const db = freshDb();
    migrate(db);
    migrate(db);
    const row = db
      .prepare<[], { value: string }>(
        "SELECT value FROM meta WHERE key = 'applied_migrations'",
      )
      .get() as { value: string } | undefined;
    const applied = JSON.parse(row!.value) as string[];
    expect(applied).toEqual(['0001-init']);
    db.close();
  });

  it('creates all expected tables', () => {
    const db = freshDb();
    migrate(db);
    const tables = db
      .prepare<[], { name: string }[]>('SELECT name FROM sqlite_master WHERE type = ?')
      .all('table')
      .map((r) => r.name);
    expect(tables).toContain('files');
    expect(tables).toContain('entities');
    expect(tables).toContain('relations');
    expect(tables).toContain('findings');
    expect(tables).toContain('meta');
    db.close();
  });

  it('creates expected indexes', () => {
    const db = freshDb();
    migrate(db);
    const indexes = db
      .prepare<[], { name: string }[]>('SELECT name FROM sqlite_master WHERE type = ?')
      .all('index')
      .map((r) => r.name);
    expect(indexes).toContain('idx_files_path');
    expect(indexes).toContain('idx_entities_file_id');
    expect(indexes).toContain('idx_entities_kind');
    expect(indexes).toContain('idx_findings_file_id');
    expect(indexes).toContain('idx_findings_rule');
    db.close();
  });
});
