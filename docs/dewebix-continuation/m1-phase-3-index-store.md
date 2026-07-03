# Phase 3 (M1-finish) — Index Store

**Goal:** Stand up the SQLite index via `better-sqlite3`, with the §7.1 schema **frozen** even though only some tables are populated by M1. This is the foundation M2 analyzers and later milestones read against — locking the schema now prevents costly migrations.

**Reuses:** `docs/archive/dewebix-m1/phase-3-index-store.md` is the frozen source of truth for this phase; this file re-states the work, scopes it for the current build state, and adds concrete commits/tests.

---

## 0. Assumptions I'm Making (correct me before review)

1. **DDL exactly as specified in `archive/dewebix-m1/spec.md` §3.3.** M1 froze this DDL; we do not change columns in M1-finish. M2 extensions land as migration `0002-…`, `0003-…`, etc.
2. **One DDL file, one migrations runner.** No fancy migrations framework — the runner just runs any `00XX-*.sql` not yet recorded in `meta.applied_migrations`.
3. **Hash cache is JSON-on-disk for M1.** `better-sqlite3` would be heavier; we defer to JSON for now and migrate to SQLite-keyed if/when the cache gets read-heavy. (Spec §7 calls it "hash cache" — JSON-backed is allowed.)
4. **Tests use real SQLite files under `tests/.tmp/`**, not `:memory:`. Matches production behavior. Coverage thresholds gated from the moment the gate is added.
5. **WAL mode on by default.** The archive doc lists WAL as desired; we enable it.

---

## 1. Scope

### In

- `npm install better-sqlite3` (pinned current stable with prebuilt binaries for Node 20 + 22 on linux/macOS/win).
- `src/index/store.ts` — `openStore(filePath)` opens/creates DB, returns typed wrapper; enforces `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.
- `src/index/sql/0001-init.sql` — DDL matching `archive/dewebix-m1/spec.md` §3.3.
- `src/index/migrations.ts` — `migrate(db)` applies unrecorded migrations in order; records in `meta(key='applied_migrations', value=jsonList)`. Sets `meta(key='schema_version', value='1')`.
- `src/index/types.ts` — interface shapes used by the repository and tests.
- `src/index/repo.ts` — typed repository wrapping SQL:
  - files: `upsertFile`, `getFileByPath`, `getFileById`, `deleteFile`
  - entities: `insertEntity`, `getEntityById`, `getEntitiesByFile`, `getEntityByKind`
  - relations: `insertRelation`
  - findings: `insertFinding` (idempotent on `finding_id`), `getFindingsByFile`, `getFindingsByRule`, `countFindings`
  - meta: `getMeta`, `setMeta`
- `src/index/hash-cache.ts` — read/write `.dewebix/hash-cache.json`; corruption logged + replaced with empty cache; forward-compat (unknown keys preserved).
- `src/index/errors.ts` — `StoreError`, `MigrationError`, `HashCacheError` extending `Error` with typed codes.
- **Tests** (unit under `tests/unit/index/`, integration under `tests/integration/`):
  - Round-trip: insert file → entity → finding → relation; query back; assert shape.
  - Migration v0 → v1: open empty DB; `migrate(db)`; assert `meta.schema_version === '1'`.
  - Migration idempotency: re-running is a no-op.
  - FK cascade: delete file → entities/findings/relations removed.
  - FK enforcement: orphan insert fails.
  - Hash cache: write/read round-trip; corrupt JSON → fresh cache (no throw).
  - Cross-handle: two `openStore` calls on the same path see each other's writes.

### Out

- Analyzers, blast radius, plan, ledger, codemods — all later milestones.
- Performance tuning beyond enabling WAL.
- Concurrent writer safety (single-writer-at-a-time is acceptable; bench later).
- Multi-DB support.

---

## 2. File-level decomposition (what to create)

```
src/
  index/
    store.ts          openStore(); PRAGMA enforcement
    migrations.ts     migrate(db); apply-pending-migrations
    repo.ts           typed CRUD/queries
    types.ts          shared interfaces
    hash-cache.ts     JSON-backed cache
    errors.ts         StoreError, MigrationError, HashCacheError
    sql/
      0001-init.sql   §7.1 M1 DDL
tests/
  unit/
    index/
      store.test.ts
      migrations.test.ts
      repo.test.ts
      hash-cache.test.ts
  integration/
    index/
      store-roundtrip.test.ts   # open twice, see same data
      cascade.test.ts           # delete file → entities gone
  .tmp/                          # gitignored; tests write temp DBs here
```

Modify `package.json`: add `better-sqlite3` dep. Modify `vitest.config.ts`: no change to coverage thresholds yet for `src/index/**`; that gate is added in Phase 7 (matches archive). Modify `.gitignore`: ensure `.dewebix/` and `tests/.tmp/` are ignored.

---

## 3. Acceptance criteria

- [ ] `openStore('.dewebix/index.sqlite')` creates the DB if missing; subsequent opens preserve data.
- [ ] `meta.schema_version === '1'` after first migration.
- [ ] `meta.applied_migrations` list grows deterministically; rerun is a no-op.
- [ ] `PRAGMA foreign_keys` reports `1`; `PRAGMA journal_mode` reports `wal`.
- [ ] Round-trip query returns byte-identical JSON-serialized data.
- [ ] Deleting a file row removes its entities/findings/relations via cascade.
- [ ] Orphan entity insert is rejected (FK enforced).
- [ ] Hash cache survives runs; invalidates correctly on file content change.
- [ ] `npm test -- --grep index` is green.
- [ ] Subsequent `openStore` against the same path after writes returns identical data.

## Verification

```bash
npm test -- --grep index
```

Manual smoke (committed as `tests/integration/index/store-roundtrip.test.ts`):

1. `openStore` against a temp file under `tests/.tmp/<uuid>/index.sqlite`.
2. Insert one file row + 3 entities + 5 findings + 2 relations.
3. Open a second handle on the same path; query and assert byte-identical results.
4. Delete the file row; assert entities/findings/relations are gone (cascade).
5. Close both handles; reopen; assert `meta.schema_version === '1'`.

---

## 4. Tasks

### Task 3.1 — Add `better-sqlite3` dependency

**Description:** Install + verify prebuilt binaries for our matrix. Add a `postinstall` script (`scripts/check-better-sqlite3.js`) that runs `node -e "require('better-sqlite3')"` and prints a useful error if it fails.

**Acceptance:**
- [ ] `npm install` succeeds on macOS arm64, Linux x64, Windows x64 (CI matrix covers this).
- [ ] `node -e "require('better-sqlite3')"` runs without error.
- [ ] README troubleshooting section exists for common `node-gyp` failures.

**Files touched:** `package.json`, `scripts/check-better-sqlite3.js`, `README.md` (add Troubleshooting section).

### Task 3.2 — DDL + migrations runner

**Description:** Write `src/index/sql/0001-init.sql` matching `archive/dewebix-m1/spec.md` §3.3 exactly. Add `src/index/migrations.ts` with `migrate(db)` that applies any unrecorded migrations, then sets `meta(key='schema_version', value='1')`.

**Acceptance:**
- [ ] Empty DB before; `migrate(db)` runs and populates; rerun is a no-op.
- [ ] `meta.schema_version === '1'`.
- [ ] All tables have indexes on `(file_id)`, `(kind)`, `(rule)`.
- [ ] `applied_migrations` list contains `'0001-init'`.

**Files touched:** `src/index/sql/0001-init.sql`, `src/index/migrations.ts`, `tests/unit/index/migrations.test.ts`.

### Task 3.3 — Repository wrapper (typed)

**Description:** Typed methods on top of SQL. All queries parameterized (no SQL string concatenation outside `sql/` files). No `any` in exported signatures.

**Acceptance:**
- [ ] Round-trip test covers each method (insert + read).
- [ ] No SQL interpolation outside `sql/` files.
- [ ] All exported methods are typed.

**Files touched:** `src/index/repo.ts`, `src/index/store.ts`, `src/index/types.ts`, `tests/unit/index/repo.test.ts`.

### Task 3.4 — File-hash cache

**Description:** JSON-backed `Map<string, string>` keyed by repo-relative path. API: `readCache(file)`, `writeCache(file, cache)`. Corruption handling: log + start fresh. Forward-compat: unknown keys preserved.

**Acceptance:**
- [ ] Write/read round-trip preserves all entries.
- [ ] Corrupt JSON → fresh cache, never throws (test: write garbage, read returns empty cache).
- [ ] Unknown top-level keys are preserved across read/write cycles.

**Files touched:** `src/index/hash-cache.ts`, `tests/unit/index/hash-cache.test.ts`.

### Task 3.5 — `PRAGMA foreign_keys = ON` + WAL

**Description:** Make sure every connection sets both pragmas. Add an integration test that proves cascade by attempting an orphan insert.

**Acceptance:**
- [ ] FK enforcement proven by an attempted orphan-entity insert that fails.
- [ ] `PRAGMA journal_mode` returns `wal` immediately after `openStore`.

**Files touched:** `src/index/store.ts`, `tests/integration/index/cascade.test.ts`, `tests/unit/index/store.test.ts`.

---

## 5. Checkpoint (post-Phase-3)

- [ ] `openStore` works against temp + real paths.
- [ ] All round-trip tests pass.
- [ ] Cascade test passes.
- [ ] Orphan-insert test passes.
- [ ] `npm test` green overall (Phase 1 and 2 tests still passing).
- [ ] `meta.schema_version === '1'` after a fresh open.

## 6. Commit guidance

- Commit 1: `build(deps): add better-sqlite3 (pinned for Node 20+22 prebuilt matrix)`.
- Commit 2: `feat(index): migration runner + 0001-init.sql`.
- Commit 3: `feat(index): typed repository wrapper`.
- Commit 4: `feat(index): file-hash cache`.
- Commit 5: `chore(index): PRAGMA foreign_keys=ON + WAL + cascade test`.
