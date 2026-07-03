import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from '../../../src/index/store.js';

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-store-test-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('openStore()', () => {
  it('creates the database file when it does not exist', () => {
    const dbPath = join(tmpDir, 'index.sqlite');
    const db = openStore(dbPath);
    expect(db.open).toBe(true);
    db.close();
  });

  it('opens an existing database without re-migrating', () => {
    const dbPath = join(tmpDir, 'index.sqlite');
    const db1 = openStore(dbPath);
    db1.close();

    const db2 = openStore(dbPath);
    expect(db2.open).toBe(true);
    db2.close();
  });

  it('enforces PRAGMA foreign_keys = ON', () => {
    const dbPath = join(tmpDir, 'index.sqlite');
    const db = openStore(dbPath);
    const result = db.pragma('foreign_keys', { simple: true }) as number;
    expect(result).toBe(1);
    db.close();
  });

  it('enforces PRAGMA journal_mode = WAL', () => {
    const dbPath = join(tmpDir, 'index.sqlite');
    const db = openStore(dbPath);
    const result = db.pragma('journal_mode', { simple: true }) as string;
    expect(result).toBe('wal');
    db.close();
  });

  it('sets meta.schema_version to 1 on a fresh DB', () => {
    const dbPath = join(tmpDir, 'index.sqlite');
    const db = openStore(dbPath);
    const row = db
      .prepare<[], { value: string }>(
        "SELECT value FROM meta WHERE key = 'schema_version'",
      )
      .get() as { value: string } | undefined;
    expect(row?.value).toBe('1');
    db.close();
  });

  it('creates parent directories when they do not exist', () => {
    const dbPath = join(tmpDir, 'nested', 'deep', 'index.sqlite');
    const db = openStore(dbPath);
    expect(db.open).toBe(true);
    db.close();
  });
});
