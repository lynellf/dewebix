/**
 * Database store factory.
 *
 * Opens (or creates) a SQLite database at the given path, enforces
 * required PRAGMAs, runs pending migrations, and returns the
 * underlying Database handle (backed by sql.js WASM).
 *
 * All consumers should use this factory — do not call
 * `openSqlite(...)` directly.
 */
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { migrate } from './migrations.js';
import { StoreError } from './errors.js';
import { openSqlite, initSqlJsSync, type Database } from './sqlite-adapter.js';

// ---------------------------------------------------------------------------
// Module-level async initialisation
// ---------------------------------------------------------------------------

/**
 * One-time initialisation that must be called before any `openStore()` call.
 * Starts loading the sql.js WASM module in the background; the returned promise
 * resolves when the module is ready.
 *
 * Safe to call multiple times (subsequent calls are no-ops after the first).
 */
export const initStore: () => Promise<void> = initSqlJsSync;

// ---------------------------------------------------------------------------
// PRAGMAs
// ---------------------------------------------------------------------------

/** PRAGMA name → value pairs to enforce on every connection. */
const ENFORCED_PRAGMAS: [string, string | number][] = [
  ['foreign_keys', 'ON'],
  // WAL is intentionally omitted — WASM SQLite (sql.js) does not support WAL.
  // The CLI's single-process model accepts the default journal_mode = DELETE.
];

/**
 * Open (or create) the index database at `filePath`.
 *
 * Creates the parent directory if it does not exist.
 * Sets `foreign_keys = ON` on every connection.
 * Runs any pending migrations before returning.
 *
 * @param filePath - Absolute or relative path to the SQLite file.
 * @returns A configured Database instance.
 * @throws StoreError if the database cannot be opened.
 */
export function openStore(filePath: string): Database {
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

  let db: Database;
  try {
    db = openSqlite(filePath);
  } catch (err) {
    throw new StoreError('STORE_OPEN', `Cannot open database at '${filePath}'`, err);
  }

  // Enforce required pragmas on every connection.
  for (const [name, value] of ENFORCED_PRAGMAS) {
    try {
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

  return db;
}
