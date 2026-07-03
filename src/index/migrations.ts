/**
 * Migration runner for the index store.
 *
 * Applies SQL migration files in lexicographic order (0001-*, 0002-*, …)
 * that have not yet been recorded in `meta.applied_migrations`.
 * After all pending migrations are applied, sets `meta.schema_version`
 * to the latest version and records every applied migration id.
 */
import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MigrationError } from './errors.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SQL_DIR = join(__dirname, 'sql');

const SCHEMA_VERSION = '1';

/** Return sorted list of migration file basenames (e.g. '0001-init.sql'). */
function listMigrations(): string[] {
  return readdirSync(SQL_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

/** Load and execute a single migration file against the DB. */
function applyMigration(db: Database.Database, migrationId: string): void {
  const sql = readFileSync(join(SQL_DIR, migrationId), 'utf-8');
  db.exec(sql);
}

/** Read the current applied-migrations list from meta, or return []. */
function getAppliedMigrations(db: Database.Database): string[] {
  const row = db
    .prepare<[], { value: string }>(
      "SELECT value FROM meta WHERE key = 'applied_migrations'",
    )
    .get();
  if (!row) return [];
  try {
    return JSON.parse(row.value) as string[];
  } catch {
    return [];
  }
}

/** Update the applied-migrations list in meta. */
function setAppliedMigrations(db: Database.Database, ids: string[]): void {
  db.prepare(
    "INSERT OR REPLACE INTO meta (key, value) VALUES ('applied_migrations', ?)",
  ).run(JSON.stringify(ids));
}

/**
 * Run all pending migrations on an open database.
 * Idempotent — re-running migrate() on an already-up-to-date DB is a no-op.
 *
 * @param db - An open Database instance (FK pragma must already be ON)
 * @throws MigrationError on file-not-found or SQL failure
 */
export function migrate(db: Database.Database): void {
  // Ensure the meta table exists before we try to query it.
  db.exec(
    `CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
  );

  const allMigrations = listMigrations();
  // Strip .sql extension for consistent comparison.
  const applied = new Set<string>(
    getAppliedMigrations(db).map((id) => id.replace(/\.sql$/, '')),
  );
  const pending = allMigrations.filter((id) => !applied.has(id.replace(/\.sql$/, '')));

  if (pending.length === 0) {
    // Already up to date.
    const version = db
      .prepare<[], { value: string }>(
        "SELECT value FROM meta WHERE key = 'schema_version'",
      )
      .get();
    if (!version) {
      throw new MigrationError(
        'MIGRATION_INIT_FAILED',
        'No schema_version found in meta and no pending migrations',
      );
    }
    return;
  }

  const transaction = db.transaction(() => {
    for (const id of pending) {
      try {
        applyMigration(db, id);
      } catch (err) {
        throw new MigrationError(
          'MIGRATION_RUN_FAILED',
          `Failed to apply migration ${id}: ${(err as Error).message}`,
          id,
        );
      }
      // Store without .sql extension (e.g. '0001-init' not '0001-init.sql').
      applied.add(id.replace(/\.sql$/, ''));
    }

    setAppliedMigrations(
    db,
    Array.from(applied)
      .map((id) => id.replace(/\.sql$/, ''))
      .sort(),
  );
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)",
    ).run(SCHEMA_VERSION);
  });

  transaction();

  // Verify schema_version was written.
  const version = db
    .prepare<[], { value: string }>(
      "SELECT value FROM meta WHERE key = 'schema_version'",
    )
    .get();
  if (!version || version.value !== SCHEMA_VERSION) {
    throw new MigrationError(
      'MIGRATION_INIT_FAILED',
      `schema_version is '${version?.value}', expected '${SCHEMA_VERSION}' after migrations`,
    );
  }
}
