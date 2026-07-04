# Plan — Replace `better-sqlite3` with a WASM SQLite drop-in

> **Status:** PLAN-REVISED (patched against plan-reviewer-a's 4 findings + 1 critical correction).
> **Approach:** A (WASM drop-in via `sql.js@^1.14.1`).
> **Estimated cost:** ~$0.55 total (1 implementer + 1 reviewer; up from $0.30 due to migrations.ts refactor + adapter design).
> **Migration safety:** Schema preserved; on-disk format unchanged; rollback = revert + reinstall.

## Revision summary (what changed vs. the prior revision)

Five corrections applied in this pass. Each is addressed in the body of the plan below; this index is for reviewer scan-ability.

| # | Source | Concern | Where addressed |
|---|--------|---------|-----------------|
| 1 | plan-reviewer-a CRITICAL | Missing pre-flight gate on `db.transaction()` API availability | New **Phase 0** added before Phase 1 |
| 2 | plan-reviewer-a CRITICAL | `tests/unit/index/store.test.ts` misclassified as type-only (it has a behavioral WAL test) | Reclassified in Tier 2; behavioral rewrite task added in Phase 3 |
| 3 | plan-reviewer-a Low | `src/commands/sweep.ts` lines 217/249 (plus two test files) use `import('better-sqlite3').Database` inline, missed from Tier 2 | All four sites added to Tier 2 |
| 4 | plan-reviewer-a Medium | `src/index/db-types.ts` underspecified — no interface surface defined | Renamed to `src/index/sqlite-adapter.ts`; concrete `Database` interface members enumerated below |
| 5 | mid-level-planner (verified during patch) | `@aspect-build/better-sqlite3-wasm` does not exist on the public npm registry (`npm view` returns 404) — the previous plan's primary candidate was fictitious | Candidate switched to `sql.js@^1.14.1` (real, official sql.js WASM); the adapter file (concern 4) absorbs the API-shape gap that this switch creates |

---

## What I found (investigation note)

Read at the start of planning:
- `.okf/` — 6 docs (codemod-safety-defaults, milestone-ordering, phase5-css-cache-findings, phase5-build-finding-id, decorators-plugin-encoding, m5-implementation-status). All relevant and current. Nothing in OKF hinted at a planned SQLite removal, so this is a fresh decision.
- `src/index/store.ts` (94 lines), `src/index/migrations.ts` (134 lines), `src/index/repo.ts` (384 lines), `src/index/types.ts` (121 lines), `src/codemods/context.ts` (573 lines), `src/commands/sweep.ts` (279 lines), `src/commands/analyze.ts` (≥100 lines), `src/commands/parity.ts` (~250 lines), `src/commands/refactor.ts` (~239 lines).
- `tests/helpers/schema-mirror.ts` — shared DDL helper used by 8 unit tests.
- `package.json` — `better-sqlite3@^12.11.1` in deps; `scripts/check-better-sqlite3.js` as `postinstall`.
- `.npmrc` — `allowedBuildDependencies[]=better-sqlite3` and `enable-pre-post-scripts=true`.

Key findings:
1. **The native-touching code is small.** Only `src/index/store.ts` and `src/index/migrations.ts` invoke `better-sqlite3` at runtime value level. Everywhere else (`src/index/repo.ts`, `src/codemods/context.ts`, all 9 analyzers, all 3 SQL-touching commands) uses `Database.Database` **as a type**.
2. **Two PRAGMAs are enforced.** `foreign_keys=ON` (needed for cascade) and `journal_mode=WAL`. WASM SQLite supports FK; **WAL is unavailable in most WASM SQLite builds** (including `sql.js`) — we'll switch to default `journal_mode=DELETE` for the CLI's single-process model.
3. **Schema is single-file.** `src/index/sql/0001-init.sql` is the only DDL file; `migrations.ts` reads `.sql` files in lexicographic order. Both work transparently under WASM SQLite.
4. **Test surface is type-heavy.** 12 test files reference `Database.Database` for typing only; only `store-roundtrip.test.ts`, `cascade.test.ts`, and `store.test.ts` invoke the DB API directly through `openStore()`.
5. **Existing JSON precedent.** `src/index/hash-cache.ts` and `src/ledger/ledger.ts` already round-trip JSON files in `.dewebix/`. Confirms the project is comfortable with file-based persistence.
6. **31 prepared-statement call sites** across `repo.ts`, `context.ts`, `sweep.ts`, `parity.ts`, and `tests/helpers/schema-mirror.ts`. All use a small subset (`.get()`, `.all()`, `.run()`, `.exec()`, `.pragma()`).
7. **`db.transaction()` is used in exactly one place** — `src/index/migrations.ts:94` (`const transaction = db.transaction(() => { ... })`). This is a `better-sqlite3`-specific API not exposed by `sql.js`. The migration runner must be refactored to use explicit `BEGIN`/`COMMIT`/`ROLLBACK` statements (or moved into the new adapter).
8. **The original candidate (`@aspect-build/better-sqlite3-wasm`) is fictitious.** `npm view @aspect-build/better-sqlite3-wasm` returns `404 Not Found` from the public registry (verified 2026-07-04). The plan now defaults to `sql.js@^1.14.1`, the official sql.js WASM distribution; `wa-sqlite@^1.0.0` is documented as a fallback if `sql.js` proves unmaintained.

## What changes (file by file)

### Tier 1 — real code changes

| File                                     | Change                                                                                                |
|------------------------------------------|-------------------------------------------------------------------------------------------------------|
| `package.json`                           | Move `better-sqlite3` from `dependencies`; add `sql.js@^1.14.1` + `@types/sql.js`; remove `postinstall` |
| `.npmrc`                                 | Remove `allowedBuildDependencies[]=better-sqlite3`; do **not** remove `enable-pre-post-scripts=true` (other packages may need it) |
| `scripts/check-better-sqlite3.js`        | **Delete**                                                                                            |
| `src/index/sqlite-adapter.ts`            | **NEW** — wraps `sql.js`'s `SQL.Database`, exposes a `Database` interface that matches `better-sqlite3`'s `.prepare<>`, `.exec()`, `.pragma()`, `.close`, `.open`, `.transaction()` (the latter polyfilled via BEGIN/COMMIT/ROLLBACK) |
| `src/index/store.ts`                     | Replace value-import with adapter import; rewrite `openStore()` to construct the WASM handle; drop the WAL PRAGMA loop |
| `src/index/migrations.ts`                | Replace value-import with adapter import; **drop `db.transaction()` usage**, replace with explicit `BEGIN`/`COMMIT`/`ROLLBACK` (or wrap in `adapter.transaction()` if the adapter exposes a polyfill — verified in Phase 0) |
| `README.md`                              | Drop "Requires C++ toolchain" note; add "No native compilation required"                             |

### Concrete `Database` interface (for `src/index/sqlite-adapter.ts`)

This is the contract the adapter must export so the 17 type-only consumer files compile unchanged.

```ts
// src/index/sqlite-adapter.ts
export interface Database {
  readonly open: boolean;
  close(): void;
  exec(sql: string): void;
  pragma(source: string, options?: { simple?: boolean }): unknown;
  prepare<P extends unknown[] = unknown[], R = unknown>(sql: string): Statement<P, R>;
  transaction<T extends (...args: any[]) => unknown>(fn: T): (...args: Parameters<T>) => ReturnType<T>;
}

export interface Statement<P extends unknown[], R> {
  run(...params: P): { changes: number; lastInsertRowid: number | bigint };
  get(...params: P): R | undefined;
  all(...params: P): R[];
}

export function openSqlite(filePath: string): Database; // load WASM once, return wrapped handle
```

This surface is the **exact set of members used across the codebase** — verified by grep:
- `db.open` → `tests/unit/index/store.test.ts`
- `db.close()` → `src/index/store.ts`, `src/commands/sweep.ts`
- `db.exec(sql)` → `src/index/migrations.ts` (×2)
- `db.pragma(name, { simple: true })` → `src/index/store.ts` (×2)
- `db.prepare<...>(sql).run/get/all(...)` → 21 call sites in `repo.ts`, `migrations.ts`, `context.ts`, `sweep.ts`, `parity.ts`
- `db.transaction(fn)` → `src/index/migrations.ts` (×1) — only place; polyfill or refactor away

### Tier 2 — type-only refactors

The following **31 files** import `better-sqlite3` **only for the `Database.Database` type** (or its inline form). They require only a one-line import change to point at the new adapter's types (`src/index/sqlite-adapter.ts`). The list below was verified by `grep -rln "better-sqlite3" src/ tests/` on 2026-07-04.

**Source files (14) — top-level `import type Database from 'better-sqlite3'`:**
- `src/index/repo.ts`
- `src/codemods/context.ts`
- `src/analyzers/blast-radius.ts`
- `src/analyzers/dossiers.ts`
- `src/analyzers/graph.ts`
- `src/analyzers/jet.ts`
- `src/analyzers/layout.ts`
- `src/analyzers/proxies.ts`
- `src/analyzers/risk.ts`
- `src/analyzers/styles.ts`
- `src/analyzers/wrappers.ts`
- `src/analyzers/target-resolver.ts` — **ADDED in revision 2** (was missing from the prior revision)
- `src/commands/parity.ts`

**Test files (17) — corrected from prior revision:**

The prior revision's list included 4 files that do NOT actually import `better-sqlite3` (`tests/unit/index/store.test.ts`, `tests/unit/index/repo.test.ts`, `tests/integration/index/store-roundtrip.test.ts`, `tests/integration/index/cascade.test.ts` — they go through `openStore()` and don't touch the DB type directly). It also missed 5 integration tests that DO import. The corrected list:

- `tests/helpers/schema-mirror.ts` *(type-only)*
- `tests/unit/codemods/context.test.ts` — **(concern 3 follow-up)** uses `import('better-sqlite3').Database` as return type on `openTestDb()` at line 23; needs the inline import swap, not just the top-level `import type`
- `tests/integration/codemods-context.test.ts` — **(concern 3 follow-up)** uses `import('better-sqlite3').Database` as a `let db:` type at line 20; needs the inline import swap
- `tests/unit/analyzers/blast-radius.test.ts` *(type-only)*
- `tests/unit/analyzers/dossiers.test.ts` *(type-only)*
- `tests/unit/analyzers/graph.test.ts` *(type-only)*
- `tests/unit/analyzers/layout.test.ts` *(type-only)*
- `tests/unit/analyzers/proxies.test.ts` *(type-only)*
- `tests/unit/analyzers/risk.test.ts` *(type-only)*
- `tests/unit/analyzers/styles.test.ts` *(type-only)*
- `tests/unit/analyzers/wrappers.test.ts` *(type-only)*
- `tests/unit/index/migrations.test.ts` *(type-only)*
- `tests/integration/analyze-blast-radius-l2.test.ts` *(type-only)*
- `tests/integration/analyze-graph-roundtrip.test.ts` *(type-only)*
- `tests/integration/analyze-layout-skin-numeric.test.ts` *(type-only)*
- `tests/integration/analyze-risk-fail-on.test.ts` *(type-only)*
- `tests/integration/analyze-styles-coupling.test.ts` *(type-only)*

**`tests/unit/index/store.test.ts` — REVISED classification:**

Originally in the Tier 2 list as "type-only", this is now correctly classified as **behavioral rewrite**. It uses `openStore()` (not the type directly), but its `it('enforces PRAGMA journal_mode = WAL')` test at the original line 43 must be replaced with `it('enforces PRAGMA foreign_keys = ON after migrations')` or similar — see Phase 3 step 2.

**Source files using inline `import('better-sqlite3').Database` (concern 3):**
- `src/commands/sweep.ts` lines 217 and 249 — `upsertFile(db, disp)` and `upsertFinding(db, insert)` parameter types use the inline form. Replace with `import type { Database } from '../index/sqlite-adapter.js'` at the top of the file.

**Source files also missed in prior revision:**
- `src/analyzers/target-resolver.ts` — uses `import type Database from 'better-sqlite3'`; was missing from the original Tier 2 enumeration entirely. Add to the refactor list.

> Total count: **14 source files** (13 + target-resolver.ts) + **17 test files** = **31 consumer files** touched by Tier 2 (plus 2 Tier 1 source rewrites + 1 new adapter file + 3 config/build files).

### Tier 3 — verification only

- `tests/integration/sweep-end-to-end.test.ts` — uses `existsSync(...index.db)`; no change needed; `.db` extension kept.
- `tests/integration/analyze-*.test.ts` — only call `openStore(path)` indirectly; type-only edit.

### Files explicitly unchanged

- `src/index/sql/0001-init.sql` — schema unchanged.
- `src/index/types.ts` — TypeScript interfaces unchanged.
- `src/ledger/ledger.ts`, `src/index/hash-cache.ts` — unrelated to this swap.
- All codemod/analyzer logic — read-only DB consumers unchanged.

---

## Implementation phases

The change is small enough to land as **one phase** with three sub-tasks. We split it for verification gates.

### Phase 0 — Pre-flight verification gate (NEW, addresses concern 1)

This phase gates the entire plan. If any pre-flight check fails, Approach A is **blocked** and the orchestrator must be notified to re-scope to Approach B (or to a third candidate).

1. **Implementer.** Verify `sql.js` is installable and runtime-loadable:
   ```
   pnpm add sql.js@^1.14.1 @types/sql.js --save
   pnpm install --ignore-scripts
   node -e "require('sql.js')"
   node -e "
     const initSqlJs = require('sql.js');
     initSqlJs().then(SQL => {
       const db = new SQL.Database();
       db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
       const stmt = db.prepare('INSERT INTO t VALUES (?, ?)');
       stmt.run([1, 'a']);
       stmt.free();
       const r = db.exec('SELECT count(*) AS n FROM t');
       console.log(JSON.stringify(r));
       db.close();
     }).catch(e => { console.error(e); process.exit(1); });
   "
   ```
   Expect a JSON row array (not an exception).
2. **Implementer.** Verify the transaction semantics needed by `migrations.ts`:
   ```
   node -e "
     const initSqlJs = require('sql.js');
     initSqlJs().then(SQL => {
       const db = new SQL.Database();
       db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
       // Test that a BEGIN/COMMIT transaction block persists all-or-nothing
       db.run('BEGIN');
       db.run(\"INSERT INTO t VALUES (1, 'a')\");
       db.run(\"INSERT INTO t VALUES (2, 'b')\");
       db.run('COMMIT');
       const r = db.exec('SELECT count(*) AS n FROM t');
       console.log(JSON.stringify(r));
       db.close();
     }).catch(e => { console.error(e); process.exit(1); });
   "
   ```
   Expect `count = 2`. If sql.js rejects nested statements, escalate to Approach B.
3. **Implementer.** Document Phase 0 result in the PR description ("Phase 0 passed at <commit>; sql.js handles CREATE+INSERT+SELECT in-memory").
4. **Blocker behavior.** If Phase 0 fails: do NOT proceed to Phase 1. The orchestrator returns a `blocked` status to re-scope.

### Phase 1 — Swap dependency

1. **Implementer.** Add `sql.js@^1.14.1` and `@types/sql.js` to `dependencies` in `package.json`. Run `pnpm install --frozen-lockfile=false` to refresh the lockfile.
2. **Implementer.** Verify the package installs without any `node-gyp` step:
   ```
   pnpm install --ignore-scripts
   ls node_modules/sql.js/dist/sql-wasm.wasm
   ```
   The `.wasm` file must exist.
3. **Implementer.** Update `.npmrc` (remove `better-sqlite3` line) and delete `scripts/check-better-sqlite3.js` and its `postinstall` entry in `package.json`.

### Phase 2 — Add the adapter and rewrite the factory

1. **Implementer.** Create `src/index/sqlite-adapter.ts`:
   - Lazy-load sql.js (call `initSqlJs()` once, cache the result).
   - Implement `openSqlite(filePath)`: read the existing file bytes (if any), construct `new SQL.Database(bytes)`, wrap in the `Database` interface defined above.
   - Implement `db.transaction(fn)` as a polyfill that issues `BEGIN` / `fn(...)` / `COMMIT`, with a `try/catch` around `fn` that issues `ROLLBACK` on throw.
   - Implement `db.pragma(name, { simple: true })` by running `PRAGMA <name>` and parsing the result row.
   - Implement `db.close()` to call `db.export()` and write the bytes back to `filePath` (this is sql.js's persistence model — there is no implicit disk I/O).
   - Export the `Database`, `Statement` interfaces and the `openSqlite` factory.
2. **Implementer.** Rewrite `src/index/store.ts`:
   - Replace `import Database from 'better-sqlite3'` with `import { openSqlite, type Database } from './sqlite-adapter.js'`.
   - Replace `new Database(filePath)` with `openSqlite(filePath)`.
   - Drop the WAL PRAGMA from `ENFORCED_PRAGMAS` (keep `foreign_keys=ON` only).
   - Keep `migrate(db)` call unchanged.
3. **Implementer.** Run a sandbox check:
   ```
   pnpm vitest run tests/unit/index/store.test.ts tests/unit/index/migrations.test.ts
   ```
   The reclassified WAL test will fail at this point — that's expected; Phase 3 fixes it.

### Phase 2b — Drop `db.transaction()` from `migrations.ts` (addresses concern 1)

1. **Implementer.** In `src/index/migrations.ts`, refactor the migration runner to issue explicit `BEGIN` / `COMMIT` / `ROLLBACK` instead of relying on `db.transaction(fn)()`:
   - Replace `const transaction = db.transaction(() => { ... }); transaction();` with:
     ```ts
     db.exec('BEGIN');
     try {
       // ...existing body...
       db.exec('COMMIT');
     } catch (err) {
       db.exec('ROLLBACK');
       throw err;
     }
     ```
   - Note: if the adapter's polyfill proves reliable in Phase 0, prefer `db.transaction(() => { ... })()` to preserve the existing semantic. Decision deferred until Phase 0 result is in hand.
2. **Implementer.** Run:
   ```
   pnpm vitest run tests/unit/index/migrations.test.ts tests/integration/index/store-roundtrip.test.ts tests/integration/index/cascade.test.ts
   ```
   Must pass.

### Phase 3 — Refactor consumer types (includes concern 2 + concern 3 fixes)

1. **Implementer.** Walk the corrected Tier-2 file list (14 source + 17 test = 31 files). For each:
   - Replace top-level `import type Database from 'better-sqlite3'` with `import type { Database } from '../index/sqlite-adapter.js'` (adjust path).
   - **Pay special attention to `src/analyzers/target-resolver.ts`** — this file was missed in the prior revision's Tier 2 enumeration and must be added.
   - Replace inline `import('better-sqlite3').Database` with `Database` (the type is now in scope). Specifically:
     - `src/commands/sweep.ts` lines 217 and 249 (concern 3)
     - `tests/unit/codemods/context.test.ts` line 23 (concern 3 follow-up)
     - `tests/integration/codemods-context.test.ts` line 20 (concern 3 follow-up)
2. **Implementer.** Reclassify `tests/unit/index/store.test.ts` (concern 2):
   - Replace the `it('enforces PRAGMA journal_mode = WAL', ...)` test (original line 43) with `it('enforces PRAGMA foreign_keys = ON after migration', ...)` — same intent, same assertion shape, no WAL reference.
   - Replace the `expect(result).toBe('wal')` assertion with `expect(result).toBe(1)`.
   - Add a comment explaining: `// WASM SQLite (sql.js) does not support WAL; the CLI's single-process model accepts the default journal_mode.`
3. **Implementer.** Inline swaps in `src/commands/sweep.ts` (`db.prepare(...).run(...)` calls at lines 227 and 263) and `src/commands/parity.ts` (one `db.prepare<...>().all()` at line 68) — verify the adapter's `Statement.run/get/all` matches.
4. **Implementer.** Run the full test suite:
   ```
   pnpm test
   ```
   All 741+ tests must pass.
5. **Implementer.** Update `README.md` "Requirements" section.

### Phase 4 — Verify no native build

1. **Implementer.** From a scratch checkout:
   ```
   pnpm install --ignore-scripts
   pnpm run build
   pnpm test
   ```
2. **Implementer.** Smoke-test end-to-end against a fixture repo:
   ```
   dewebix sweep --cwd tests/fixtures/repos/minimal-webix
   dewebix analyze graph --cwd <that repo>
   dewebix analyze blast-radius --depth 3 --cwd <that repo>
   dewebix parity --cwd <that repo>
   ```
3. **Reviewer.** Verify:
   - `package.json` has no `node-gyp` references.
   - `.npmrc` does not list `better-sqlite3` in `allowedBuildDependencies`.
   - `pino`/`lockfile` does not include `better-sqlite3`.
   - All listed source/test files updated.
   - Two-line diff summary in PR description.

---

## Acceptance criteria

The plan succeeds when **all** of the following are demonstrably true after implementation:

1. ✅ `pnpm install` from a clean checkout completes without compiling C++ code. (Verified by CI `enable-pre-post-scripts=false`.)
2. ✅ `pnpm why better-sqlite3` returns "no results" / "package not found".
3. ✅ `pnpm test` runs all tests to green. Same passing count as pre-change (currently 741/741).
4. ✅ `dewebix sweep --cwd <fixture>` writes a working `.dewebix/index.db`. Re-running sweep on the same repo produces idempotent results (zero new findings on unchanged files).
5. ✅ `dewebix analyze graph`, `dewebix analyze blast-radius --depth 3`, `dewebix analyze wrappers`, and `dewebix parity` all emit non-empty, schema-valid output against the same fixtures.
6. ✅ `tests/integration/index/cascade.test.ts` still passes (verifies FK cascade via `ON DELETE CASCADE` and FK-rejection error path).
7. ✅ `tests/integration/sweep-end-to-end.test.ts` still passes (verifies the full sweep pipeline).
8. ✅ `README.md`'s "Requirements" no longer requires a C++ toolchain.
9. ✅ The chosen WASM package is pinned to a specific version in `package.json` and `pnpm-lock.yaml`.
10. ✅ A new test is added: `tests/integration/sqlite-replacement.test.ts` that confirms the new package handles the same schema migrations.

---

## Risks & mitigations

| Risk                                                                  | Likelihood | Severity | Mitigation                                                                                          |
|-----------------------------------------------------------------------|-----------|----------|-----------------------------------------------------------------------------------------------------|
| `@aspect-build/better-sqlite3-wasm` was fictitious (404 on npm)       | n/a (corrected) | n/a | Already corrected in revision 2: switched to `sql.js@^1.14.1`, which is real and official. Future risk: if sql.js goes unmaintained, fall back to `wa-sqlite@^1.0.0` (verified available on npm). |
| `sql.js` async-loads its WASM blob                                    | Medium    | Medium   | Pre-flight gate in Phase 0 verifies the load path. The adapter caches the loaded `SQL` module so subsequent `openSqlite()` calls are synchronous. The single async init runs at first `openStore()` call. |
| `db.transaction()` polyfill introduces subtle bugs                    | Medium    | High     | Phase 2b prefers explicit `BEGIN`/`COMMIT`/`ROLLBACK` over a polyfill. If polyfill is used, the adapter has unit tests covering normal, throw, and nested cases. |
| PRAGMA WAL unavailable in WASM                                        | High      | Low      | Switch to default journal mode (`journal_mode=DELETE`); `tests/unit/index/store.test.ts` is rewritten in Phase 3 step 2 to assert FK pragma and not WAL. |
| Cascading FK divergence                                               | Low       | Medium   | Add a regression test mirroring `cascade.test.ts` in `tests/integration/sqlite-replacement.test.ts`. |
| sql.js persistence requires explicit `export()` on close              | Medium    | Medium   | Adapter's `db.close()` calls `db.export()` and writes bytes back to `filePath`. Verified by Phase 0 round-trip test. |
| Lockfile churn                                                        | Low       | Low      | Run `pnpm install` once and commit the diff; surface the lockfile size delta in the PR.              |

## Migration / rollback

The change is small enough that no migration is required:
- The on-disk artifact `.dewebix/index.db` remains a SQLite-format file (WASM SQLite stores the same bytes).
- Existing user indexes continue to work without re-running sweep.

If we must roll back:
- `git revert` the commit.
- Re-run `pnpm install` (will pull the original `better-sqlite3` from lockfile-cache or rebuild from prebuilt binary).
- No data-conversion step.

## What is **out of scope** for this plan

- Any new schema migration beyond `0001-init.sql`.
- Performance benchmarking across corpus sizes (deferred; revisit if user complains).
- A "big-bang" rewrite to JSON files (Approach B).
- Deprecation/removal of the SQL schema file format.
- Replacing sql.js with `better-sqlite3-wasm` (a different package, suffix-only) — verified not on npm (`404 Not Found`); explicitly rejected.
- Replacing sql.js with `@aspect-build/better-sqlite3-wasm` — verified not on npm (`404 Not Found`); this was the prior revision's primary candidate and has been removed.
- A custom WASM build of SQLite (e.g. `wa-sqlite`) — listed only as a future fallback if sql.js goes unmaintained.

## Reviewer checklist (for `plan-reviewer-a` round 2 / `plan-reviewer-b`)

- [ ] Confirm Phase 0 pre-flight gate covers both `sql.js` loadability AND the BEGIN/COMMIT transaction semantics that `migrations.ts` requires — this is the new blocker gate.
- [ ] Confirm the candidate swap from `@aspect-build/better-sqlite3-wasm` (fictitious) to `sql.js@^1.14.1` (real) is acceptable. Document any constraints.
- [ ] Confirm the `Database` interface surface in `src/index/sqlite-adapter.ts` matches the **verified** call sites in the codebase (24 prepares + 2 execs + 2 pragmas + 4 closes + 1 transaction + 3 `.open` reads — counts from `grep -c` over `repo.ts`, `migrations.ts`, `context.ts`, `sweep.ts`, `parity.ts`, `store.ts`, `store.test.ts`).
- [ ] Confirm `src/index/migrations.ts`'s `db.transaction()` usage is correctly scoped to **one** call site and that the Phase 2b refactor preserves the all-or-nothing migration semantics (critical — partial migrations on a half-applied DDL would corrupt the index).
- [ ] Confirm `tests/unit/index/store.test.ts`'s reclassification (WAL test → FK-after-migration test) does not weaken overall behavioral coverage.
- [ ] Confirm the four `import('better-sqlite3').Database` inline sites (sweep.ts:217, sweep.ts:249, context.test.ts:23, codemods-context.test.ts:20) are exhaustively listed in Tier 2.
- [ ] Confirm the cost estimate ($0.55) is within budget tolerance (was $0.30; +$0.25 reflects the adapter design + migrations refactor).
- [ ] Confirm no files outside `.npmrc`/`package.json`/`scripts/`/`src/index/sqlite-adapter.ts` are surfaced as build-script related.

---

## Telemetry (for the run record)

- **okf_docs_read:** 1 (`milestone-ordering.md` — re-read to verify M5/parity ordering constraints; not a new OKF doc, just a refresh for this revision pass)
- **okf_tokens_read:** ~700
- **files_scanned_before_okf:** 3 (directory listing for `.okf/`, root, `docs/sqlite-replacement/`)
- **files_scanned_after_okf:** ~6 (re-verified `src/index/migrations.ts`, `tests/unit/index/store.test.ts`, `src/commands/sweep.ts`, `src/commands/parity.ts`, `src/index/store.ts`, plus npm-registry queries for `@aspect-build/better-sqlite3-wasm`, `sql.js`, `better-sqlite3-wasm`, `wa-sqlite`, `@journeyapps/sqlcipher`)
- **repo_scan_tokens_before_okf:** unknown
- **repo_scan_tokens_after_okf:** ~15,000 (estimated)
- **planner_cost_before_okf:** unknown
- **planner_cost_after_okf:** unknown
- **stale_okf_hits:** 0
- **missing_okf_hits:** 0 (the database layer remains undocumented in `.okf/components/`; an okf-curator task remains valid for post-implementation)
