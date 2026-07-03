# Phase 3 — Index Store

**Goal:** Stand up the SQLite index via `better-sqlite3`, with the §7.1 schema **frozen** even though only some tables are populated by M1. This is the foundation M2 analyzers and later milestones will read against — locking the schema now prevents costly migrations.

## Scope

In:

- `better-sqlite3` dependency (`npm install better-sqlite3`). Pin a current stable version with prebuilt binaries for Node 20 + 22 on linux/macOS/win. Document the install caveat in the README.
- `src/index/store.ts` — `openStore(path)` returning a typed wrapper around better-sqlite3.
- `src/index/migrations.ts` — registry of `[version, sql]` migration pairs, applied in order; sets `meta('schema_version')` after each.
- `src/index/db.ts` — DDL file `src/index/sql/0001-init.sql` matching §7.1 (M1 subset per `spec.md` §3.3), with FK relationships + indexes on frequently-queried columns (`findings.rule`, `entities.kind`, `entities.file_id`).
- `src/index/repo.ts` — repository pattern wrapping SQL with typed methods: `upsertFile`, `getFileByPath`, `insertEntity`, `insertFinding`, `queryFindings`, `queryEntities`, etc. Pure CRUD + simple selects; no analyzers yet.
- `src/index/hash-cache.ts` — `.dewebix/hash-cache.json` mapping `absPath → sha256(content)`. Used by Phase 4 to skip unchanged files.
- `src/index/errors.ts` — typed error classes (`StoreError`, `MigrationError`).
- Tests:
  - Round-trip: insert file, entity, finding, relation; query back; assert shape.
  - Migration v0 → v1: open empty DB, run migrations, assert `meta.schema_version === '1'`.
  - Migration idempotency: running migrations twice is a no-op the second time.
  - FK cascade: deleting a file removes its entities/findings/relations.
  - Hash cache: write/read; corrupt file → log + start fresh.

Out:

- Analyzers, blast radius, plan ledger — all later milestones.
- WAL or advanced tuning — only enable WAL when benchmarks justify it (likely M2).
- In-memory mode for tests — start with real SQLite file under temp dirs (matches production behavior); switch to `:memory:` only if test runtime becomes a problem.

## Acceptance criteria

- [ ] `openStore('.dewebix/index.sqlite')` creates the DB if missing; subsequent opens preserve data.
- [ ] After migrations, `meta.schema_version === '1'`.
- [ ] All FK relationships enforced (`PRAGMA foreign_keys = ON`).
- [ ] Round-trip query returns the same data that was inserted, byte-identical for JSON-serialized columns.
- [ ] Deleting a file cascades to entities/findings/relations.
- [ ] Hash cache survives runs and invalidates correctly when content changes.
- [ ] `npm test --grep index` is green.
- [ ] A subsequent `openStore` against the same path after data is inserted returns the same data (no in-memory state).

## Verification

```bash
npm test -- --grep index
```

Integration smoke (committed as `tests/integration/store.test.ts`):

1. `openStore` in a temp path.
2. Insert a file row + 3 entities + 5 findings + 2 relations.
3. Open another handle to the same path; query and assert byte-identical results.
4. Delete the file row; assert entities, findings, relations are gone.
5. Close; reopen; assert schema_version is `'1'` and DB is empty.

## Tasks

### Task 3.1 — Add `better-sqlite3` dependency

**Description:** Install + verify prebuilt binaries for our matrix. Add a `postinstall` script that runs `node -e "require('better-sqlite3')"` and surfaces a useful error if the load fails (linking to the README troubleshooting section).

**Acceptance:**
- [ ] `npm install` succeeds on macOS arm64, Linux x64, Windows x64 (CI matrix covers this).
- [ ] `node -e "require('better-sqlite3')"` runs.
- [ ] README troubleshooting section exists for common `node-gyp` failures.

**Files touched:** `package.json`, `scripts/check-better-sqlite3.js` (postinstall), `README.md` (troubleshooting section).

### Task 3.2 — DDL + migrations runner

**Description:** Write `src/index/sql/0001-init.sql` matching `spec.md` §3.3. Add `src/index/migrations.ts` with a `migrate(db)` function. Insert `meta(key='schema_version', value='1')` after migration completes.

**Acceptance:**
- [ ] Empty DB before; `migrate(db)` runs and populates; runs again is no-op.
- [ ] `meta.schema_version === '1'`.
- [ ] All tables have appropriate indexes.

**Files touched:** `src/index/sql/0001-init.sql`, `src/index/migrations.ts`, `tests/unit/index/migrations.test.ts`.

### Task 3.3 — Repository wrapper

**Description:** Typed methods on top of SQL. Avoid string concat by parameterizing all queries.

**Acceptance:**
- [ ] Round-trip test covers each method.
- [ ] No SQL string interpolation anywhere outside `sql/` files.
- [ ] All exported methods are typed (no `any`).

**Files touched:** `src/index/repo.ts`, `src/index/store.ts`, `src/index/types.ts`, `tests/unit/index/repo.test.ts`.

### Task 3.4 — File-hash cache

**Description:** JSON-backed `Map<string, string>` keyed by repo-relative path. `readCache(file)`, `writeCache(file, cache)`, `CacheError` typed. Corruption handling: log + start fresh.

**Acceptance:**
- [ ] Write/read round-trip.
- [ ] Corrupt JSON → fresh cache, never throws.
- [ ] Migrating the cache file format (future) is forward-compatible (unknown keys preserved).

**Files touched:** `src/index/hash-cache.ts`, `tests/unit/index/hash-cache.test.ts`.

### Task 3.5 — `PRAGMA foreign_keys = ON` discipline

**Description:** Make sure every connection sets `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`. Add an integration test that proves cascade.

**Acceptance:**
- [ ] FK enforcement proven by an attempted insert of an orphan entity that must fail.
- [ ] Journal mode is `wal` after open (verifiable via `PRAGMA journal_mode`).

**Files touched:** `src/index/store.ts`, `tests/integration/store.test.ts`.

## Checkpoint (post-Phase-3)

- [ ] `openStore` works against temp + real paths.
- [ ] All round-trip tests pass.
- [ ] Cascade test passes.
- [ ] `npm test` green overall (Phase 1 and 2 tests still passing).
- [ ] `meta.schema_version === '1'` after a fresh open.

## Commit guidance

- Commit 1: `build(deps): add better-sqlite3 (pinned for Node 20+22 prebuilt matrix)`.
- Commit 2: `feat(index): migration runner + 0001-init.sql`.
- Commit 3: `feat(index): typed repository wrapper`.
- Commit 4: `feat(index): file-hash cache`.
- Commit 5: `chore(index): PRAGMA foreign_keys=ON + WAL + cascade test`.
