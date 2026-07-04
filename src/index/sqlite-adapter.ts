/**
 * SQLite adapter that wraps sql.js (WASM SQLite).
 *
 * Exposes the same `Database` / `Statement` interface that the rest of the
 * codebase expects from `better-sqlite3`, so that 31 type-only consumers and
 * the two runtime consumers (`store.ts`, `migrations.ts`) compile unchanged
 * after the Tier-2 import swap.
 *
 * Persistence: sql.js keeps the database in memory.  On `close()` we call
 * `db.export()` and write the bytes back to `filePath`, so the on-disk format
 * stays identical to what `better-sqlite3` produced.
 *
 * WAL note: WASM SQLite builds (including sql.js) do not support WAL mode.
 * The CLI's single-process model accepts the default `journal_mode = DELETE`.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import type { Database as SqlJsDatabase, Statement as SqlJsStatement } from 'sql.js';

// _sqlSync is the ready-to-use sql.js module (SqlJsStatic equivalent) — set
// after initSqlJsSync() (or initStore()) has resolved.
type SqlJsModule = { Database: new (data?: ArrayLike<number>) => SqlJsDatabase };
let _sqlSync: SqlJsModule | undefined;

// Promise that resolves once the WASM module has been loaded.
let _initPromise: Promise<SqlJsModule> | null = null;

export function initSqlJsSync(): Promise<void> {
  if (_sqlSync) return Promise.resolve();
  if (!_initPromise) {
    _initPromise = import('sql.js').then(async (sqljs) => {
      // sql.js exports the init factory as the default export.
      // Calling it asynchronously returns the SqlJsStatic module with Database.
      type SqlJsModule = { Database: new (data?: ArrayLike<number>) => SqlJsDatabase };
      const initFn = sqljs.default as unknown as () => Promise<SqlJsModule>;
      const mod = await initFn();
      _sqlSync = mod;
      return mod;
    });
  }
  return _initPromise.then(() => {});
}

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface Statement<P extends unknown[] = unknown[], R = unknown> {
  run(...params: P): { changes: number; lastInsertRowid: number | bigint };
  get(...params: P): R | undefined;
  all(...params: P): R[];
}

export interface Database {
  /** True once the database has been opened. */
  readonly open: boolean;
  close(): void;
  exec(sql: string): void;
  pragma(source: string, options?: { simple?: boolean }): unknown;
  prepare<P extends unknown[] = unknown[], R = unknown>(sql: string): Statement<P, R>;
  /** Polyfill for better-sqlite3's `db.transaction(fn)`. */
  transaction<T extends (...args: unknown[]) => unknown>(fn: T): (...args: Parameters<T>) => ReturnType<T>;
}

// ---------------------------------------------------------------------------
// Statement wrapper
// ---------------------------------------------------------------------------

function wrapStatement<P extends unknown[], R>(
  stmt: SqlJsStatement,
  db: SqlJsDatabase,
): Statement<P, R> {
  return {
    run(...params: P) {
      stmt.run(params as (number | string | Uint8Array | null)[]);
      // sql.js does not expose getChanges/getLastInsertRowid on Statement.
      // Query them from the Database handle (passed in so the closure captures it).
      const lastId = db.exec('SELECT last_insert_rowid()');
      const changes = db.exec('SELECT changes()');
      stmt.free();
      return {
        lastInsertRowid: BigInt((lastId[0]?.values[0]?.[0] as number) ?? 0),
        changes: (changes[0]?.values[0]?.[0] as number) ?? 0,
      };
    },
    get(...params: P): R | undefined {
      stmt.bind(params as (number | string | Uint8Array | null)[]);
      if (stmt.step()) {
        const cols = stmt.getColumnNames();
        const vals = stmt.get();
        stmt.free();
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < cols.length; i++) {
          obj[cols[i]] = vals[i];
        }
        return obj as R;
      }
      stmt.free();
      return undefined;
    },
    all(...params: P): R[] {
      stmt.bind(params as (number | string | Uint8Array | null)[]);
      const results: R[] = [];
      const cols = stmt.getColumnNames();
      while (stmt.step()) {
        const vals = stmt.get();
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < cols.length; i++) {
          obj[cols[i]] = vals[i];
        }
        results.push(obj as R);
      }
      stmt.free();
      return results;
    },
  };
}

// ---------------------------------------------------------------------------
// Database wrapper factory
// ---------------------------------------------------------------------------

function makeDatabaseAdapter(db: SqlJsDatabase, filePath: string, persist: boolean): Database {
  let closed = false;

  function ensureOpen(): void {
    if (closed) throw new Error('Database is closed');
  }

  return {
    get open() {
      return !closed;
    },

    close() {
      if (closed) return;
      closed = true;
      if (persist) {
        const data = db.export();
        writeFileSync(filePath, Buffer.from(data));
      }
      db.close();
    },

    exec(sql: string) {
      ensureOpen();
      db.run(sql);
    },

    pragma(name: string, options?: { simple?: boolean }): unknown {
      ensureOpen();
      const result = db.exec(`PRAGMA ${name}`);
      if (options?.simple && result.length > 0 && result[0].values.length > 0) {
        return result[0].values[0]?.[0] ?? null;
      }
      return result;
    },

    prepare<P extends unknown[], R>(sql: string): Statement<P, R> {
      ensureOpen();
      return wrapStatement<P, R>(db.prepare(sql), db);
    },

    transaction<T extends (...args: unknown[]) => unknown>(
      fn: T,
    ): (...args: Parameters<T>) => ReturnType<T> {
      return (...args: Parameters<T>): ReturnType<T> => {
        ensureOpen();
        db.run('BEGIN');
        try {
          const result = fn(...args) as ReturnType<T>;
          db.run('COMMIT');
          return result;
        } catch (err) {
          db.run('ROLLBACK');
          throw err;
        }
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Test helper
// ---------------------------------------------------------------------------

/**
 * Create an in-memory database for use in unit tests.
 *
 * Unlike `openSqlite()` there is no file backing — the database is entirely
 * in memory and is discarded when `close()` is called.
 *
 * Tests must call `initStore()` (or `initSqlJsSync()`) in a `beforeAll` hook
 * before using this function.
 */
export function createTestDb(): Database {
  if (!_sqlSync) {
    throw new Error(
      'sql.js has not been initialised. Call `initStore()` in beforeAll() before createTestDb().',
    );
  }
  const db = new _sqlSync!.Database();
  return makeDatabaseAdapter(db, '', false);
}

// ---------------------------------------------------------------------------
// File-backed database
// ---------------------------------------------------------------------------

/**
 * Open (or create) a SQLite database backed by the given file.
 *
 * Reads existing bytes from `filePath` if the file exists (so existing
 * `.dewebix/index.db` files continue to work).  On first open of a new DB
 * the file does not exist yet — the ENOENT error is caught and a fresh
 * in-memory database is created.
 *
 * The database is persisted to disk on every `close()` call.
 */
export function openSqlite(filePath: string): Database {
  let bytes: Uint8Array | undefined;

  // ENOENT guard: first open of a new DB — if the file doesn't exist yet,
  // sql.js creates an empty in-memory DB (no bytes needed).
  if (existsSync(filePath)) {
    bytes = readFileSync(filePath);
  }

  if (!_sqlSync) {
    throw new Error(
      'sql.js has not been initialised. Call `initSqlJsSync()` before using openSqlite().',
    );
  }

  const db = new _sqlSync!.Database(bytes);
  return makeDatabaseAdapter(db, filePath, true);
}
