---
title: SQLite WASM Adapter (sql.js)
type: component
status: active
source_files:
  - src/index/sqlite-adapter.ts
  - src/index/store.ts
  - src/index/migrations.ts
tags:
  - database
  - sqlite
  - wasm
  - adapter
  - persistence
updated_at: 2026-07-04
---
# Summary

The SQLite adapter in `src/index/sqlite-adapter.ts` wraps `sql.js` (WASM-compiled SQLite) to provide a `better-sqlite3`-compatible `Database`/`Statement` interface. This eliminates the native `node-gyp` build requirement while preserving the `.dewebix/index.db` artifact format, all SQL query semantics, and FK cascade behavior.

# Durable knowledge

- `sql.js` replaces `better-sqlite3` as the SQLite runtime. No native compilation (node-gyp) is required at install time.
- The `.npmrc` no longer lists `better-sqlite3` in `allowedBuildDependencies`. `enable-pre-post-scripts=true` remains for other packages.
- No `postinstall` script exists — `scripts/check-better-sqlite3.js` was deleted.
- The on-disk artifact `.dewebix/index.db` remains a SQLite-format file (sql.js stores the same byte format). Downstream tools requiring `.db` do not need changes.
- The `Database` and `Statement` interfaces in `sqlite-adapter.ts` mirror the `better-sqlite3` surface: `db.prepare().run()/get()/all()`, `db.exec()`, `db.pragma()`, `db.close()`, `db.transaction(fn)` (polyfilled via explicit `BEGIN`/`COMMIT`/`ROLLBACK`).
- **WAL journal mode is not supported** — WASM SQLite builds (including sql.js) do not support WAL. The CLI's single-process model uses the default `journal_mode=DELETE`.
- `foreign_keys=ON` is still enforced via PRAGMA in `src/index/store.ts`.
- Persistence is explicit: sql.js keeps the database in memory. On `db.close()`, the adapter calls `db.export()` and writes the bytes to disk. Data not explicitly closed is lost.
- Migration runner in `migrations.ts` uses explicit `BEGIN`/`COMMIT`/`ROLLBACK` (not `better-sqlite3`'s deprecated `db.transaction()`) to preserve all-or-nothing migration semantics under sql.js.
- sql.js requires async initialisation. `initStore()` (or `initSqlJsSync()`) must be called in a `beforeAll` hook before any test uses the database.
- `createTestDb()` provides an in-memory database for unit tests (no file backing, data discarded on close).
- 82 test files and 746 tests pass with the sql.js adapter. The SQL schema (`src/index/sql/0001-init.sql`) is unchanged.

# Evidence

- `src/index/sqlite-adapter.ts` — adapter implementation wrapping sql.js
- `src/index/store.ts` — factory that opens DB, enforces PRAGMAs, runs migrations
- `src/index/migrations.ts` — migration runner with explicit BEGIN/COMMIT/ROLLBACK
- `tests/integration/sqlite-replacement.test.ts` — acceptance tests verifying persistence, FK cascade, journal mode, and schema version
- `docs/archive/sqlite-replacement/plan.md` — architectural decision record for the swap
- `docs/archive/sqlite-replacement/comparison.md` — trade-off analysis of WASM vs JSON vs no-change approaches
- 31 source/test files updated from `better-sqlite3` type imports to `sqlite-adapter.js` imports

# Related

- `.okf/concepts/milestone-ordering.md`
- `.okf/workflows/m5-implementation-status.md`
