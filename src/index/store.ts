/**
 * Database store factory.
 *
 * Opens (or creates) a SQLite database at the given path, enforces
 * required PRAGMAs, runs pending migrations, and returns the
 * underlying better-sqlite3 Database handle.
 *
 * All consumers should use this factory — do not call
 * `new Database(...)` directly.
 */
import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { migrate } from './migrations.js';
import { StoreError } from './errors.js';

/** PRAGMA name → value pairs to enforce on every connection. */
const ENFORCED_PRAGMAS: [string, string | number][] = [
  ['foreign_keys', 'ON'],
  ['journal_mode', 'WAL'],
];

/**
 * Open (or create) the index database at `filePath`.
 *
 * Creates the parent directory if it does not exist.
 * Sets `foreign_keys = ON` and `journal_mode = WAL` on every connection.
 * Runs any pending migrations before returning.
 *
 * @param filePath - Absolute or relative path to the SQLite file.
 * @returns A configured Database instance.
 * @throws StoreError if the database cannot be opened.
 */
export function openStore(filePath: string): Database.Database {
  // Ensure the parent directory exists.
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (err) {
      throw new StoreError(
        'STORE_OPEN',
        `Cannot create directory for store at '${filePath}': ${(err as Error).message}`,
        err,
      );
    }
  }

  let db: Database.Database;
  try {
    db = new Database(filePath);
  } catch (err) {
    throw new StoreError('STORE_OPEN', `Cannot open database at '${filePath}'`, err);
  }

  // Enforce required pragmas on every connection.
  // foreign_keys must be set before any DDL; WAL is re-set after migrations
  // since CREATE TABLE resets journal_mode.
  for (const [name, value] of ENFORCED_PRAGMAS) {
    try {
      if (name === 'journal_mode') {
        // Defer WAL to after migrations so it survives CREATE TABLE.
        continue;
      }
      db.pragma(`${name} = ${value}`, { simple: true });
    } catch (err) {
      db.close();
      throw new StoreError('STORE_OPEN', `Failed to apply PRAGMA ${name} = ${value}`, err);
    }
  }

  // Run migrations.
  try {
    migrate(db);
  } catch (err) {
    db.close();
    throw err instanceof Error
      ? new StoreError('STORE_OPEN', `Migration failed: ${err.message}`, err)
      : err;
  }

  // Re-apply WAL after migrations (CREATE TABLE resets journal_mode).
  for (const [name, value] of ENFORCED_PRAGMAS) {
    try {
      db.pragma(`${name} = ${value}`, { simple: true });
    } catch (err) {
      db.close();
      throw new StoreError('STORE_OPEN', `Failed to apply PRAGMA ${name} = ${value}`, err);
    }
  }

  return db;
}
