# Comparison — Three Approaches to Removing the `better-sqlite3` Native Dependency

Three approaches were considered. This document captures the concrete trade-offs.

---

## Approach A — WASM SQLite drop-in (recommended)

### What it is
Replace the `better-sqlite3` runtime with a package that compiles SQLite to WebAssembly, has no `node-gyp` dependency, and exposes a `better-sqlite3`-compatible API.

### Candidates
| Package                                | API compatibility                                  | Sync/Async       | Notes                                                                   |
|----------------------------------------|----------------------------------------------------|------------------|-------------------------------------------------------------------------|
| `@aspect-build/better-sqlite3-wasm`     | Near 1:1 (`.prepare()`, `.pragma()`, `.exec()`)    | Sync             | Third-party maintained drop-in; depends on `sql.js` internally         |
| `sql.js`                                | Lower-level; manual `Database = init(sql)` + `exec` | Mostly sync; load() async | Official sql.js WASM; mature and widely deployed                        |

**Default candidate: `@aspect-build/better-sqlite3-wasm`** because it preserves the prepared-statement ergonomics on which `src/index/repo.ts` and `src/codemods/context.ts` rely.

### Files touched
| File                                        | Change                                                                                  | Estimated diff size |
|---------------------------------------------|-----------------------------------------------------------------------------------------|---------------------|
| `package.json`                              | Drop `better-sqlite3` dep + `@types/better-sqlite3`; add WASM dep                      | ~5 lines            |
| `.npmrc`                                    | Remove `allowedBuildDependencies[]=better-sqlite3`                                    | 1 line              |
| `scripts/check-better-sqlite3.js`           | **Delete**                                                                              | -30 lines           |
| `src/index/store.ts`                        | Replace `import Database from 'better-sqlite3'`; rewrite `openStore()` to use WASM     | ~15 lines changed   |
| `src/index/migrations.ts`                   | Type-only refactor; `db.transaction()` semantics must be verified                      | ~3 lines            |
| `src/index/repo.ts`                         | Type-only refactor (`Database.Database` → new handle type)                             | ~0 lines            |
| `src/codemods/context.ts`                   | Type-only refactor                                                                       | ~0 lines            |
| `tests/helpers/schema-mirror.ts`            | Type-only refactor                                                                       | ~0 lines            |
| 11 other test files                         | Type-only refactor                                                                       | ~0 lines each       |

**Tier-1 source files needing real changes: 2 (`store.ts`, `migrations.ts`) + package.json + .npmrc + check script removal.**
**Tier-2 files needing only type-alias refactor: ~17.**

### What it preserves
- `.dewebix/index.db` remains a single SQLite database file. Downstream tooling (SARIF parity) keeps reading the same file extension.
- All 30 prepared statements across `repo.ts`, `context.ts`, and inline `sweep.ts` keep working.
- The migration runner reads `src/index/sql/0001-init.sql` unchanged.
- FK cascades continue to work in WASM SQLite.
- All 12 test files continue to pass with type-alias-only edits.

### What it gives up
- **WAL journal mode.** Native WAL is unavailable in WASM SQLite. We'll fall back to `journal_mode=DELETE` (the SQL default). Acceptable because the CLI is single-process.
- **Native performance.** Slightly slower on very large repos (10K+ files); for our target corpora this is in the noise.

### Risk profile
- **Single-point-of-failure risk:** If the candidate npm package goes unmaintained, future updates break. Mitigation: pin to a specific version, document the upgrade path in the package's `CHANGELOG.md` once in-repo.
- **Async ambiguity in some WASM builds:** `sql.js` exposes async on first load. `@aspect-build/better-sqlite3-wasm` may wrap this. Verification gate: confirm sync mode in the candidate before swap.

### Cost
- **Engineering time:** ~$0.20 (1 implementer pass).
- **Verifier time:** ~$0.10 (reviewer pass).
- **Total:** ~$0.30. Well within remaining $14.96 budget.

---

## Approach B — Static JSON output files

### What it is
Replace `.dewebix/index.db` with a directory of JSON files (one per table: `files.json`, `entities.json`, `findings.json`, `relations.json`, `meta.json`). Replace all `db.prepare(...)` calls with in-memory filters.

### Why someone might choose it
- Zero binary install footprint.
- The two existing JSON files in `.dewebix/` (hash-cache.json, state.json) already establish the pattern.
- Human-readable artifacts that survive `cat` and `git diff`.

### Files touched (worst case)

| Category                          | Files                                                                                       |
|-----------------------------------|---------------------------------------------------------------------------------------------|
| New storage layer                 | `src/index/store.ts`, `src/index/migrations.ts`, **new** `src/index/json-store.ts`        |
| Repository abstraction rewritten  | `src/index/repo.ts`                                                                         |
| CodemodContext rewritten          | `src/codemods/context.ts` (12 query patterns)                                              |
| Cascade/FK logic reimplemented    | `src/index/repo.ts`, all analyzers that join across tables                                  |
| Inline prepared statements        | `src/commands/sweep.ts` (line 227, 263), `src/commands/parity.ts`                          |
| Tests                             | 12 test files: rewrite assertion helpers, ripple through `tests/helpers/schema-mirror.ts`  |
| Schema                            | Replace SQL DDL with TypeScript-driven JSON layout                                         |

**Tier-1 source files needing real changes: 6–8.** Plus a brand-new `json-store.ts` (200+ lines).
**Tier-2 analyzers needing real changes: 4–6** (those that use `db.prepare` to join across tables, especially `blast-radius.ts`, `graph.ts`, `styles.ts`).
**Test files requiring real rewriting: 7–8.**

### What it preserves
- The on-disk artifact format is still a single `.dewebix/` directory.
- No binary code is shipped.

### What it gives up
- All SQL semantics. Joins, FK cascades, prepared-statement caching, sort-on-index — all become hand-rolled.
- Atomic-write semantics across multiple files. Partial-write recovery requires care.
- Deterministic ordering for snapshot-stable output. Today's stable orderings rely on `SELECT … ORDER BY`; JSON arrays need explicit sort keys at write time (not read time, since filters happen in memory).
- Test surface stability. `tests/integration/index/cascade.test.ts` directly asserts `db.prepare('SELECT id FROM relations WHERE id = ?').get(rel.id)` returns `undefined`; this assertion becomes a JSON file-scan assertion with weaker guarantees.

### Risk profile
- **High.** This is multi-sprint rewriting with subtle correctness risks around:
  - Cascade FK semantics (when a `files` row goes away, `entities`/`findings`/`relations` must follow).
  - Atomic multi-table updates (sweep's N-write transaction).
  - Re-introducing sort determinism (graph export's "stable timestamp = 1970-01-01..." relies on stable SQL ordering).
  - Migration semantics (no SQL files to apply; need pure-JS migration functions).

### Cost
- **Engineering time:** $1.00–$2.00 (3–7 implementer passes + rework).
- **Verifier time:** $0.30–$0.50 (multiple reviewer passes).
- **Total:** $1.30–$2.50. **Exceeds the discretionary spec scope on a $15-budget run** and introduces an outsized regression-risk surface relative to the gain.

### Recommended only as fallback
Use Approach B **only** if Approach A's chosen WASM package proves unmaintained and no replacement exists. At that point, the trade-off becomes "rewrite vs. ship a release with build tooling".

---

## Approach C — No-change (defer)

### What it is
Document the native-dependency requirement in the README; keep `better-sqlite3` and the build-script opt-in; do not change the code.

### Why someone might choose it
- No engineering work.
- Native performance preserved.
- Maturity of SQLite unchanged.

### What it gives up
- The user's stated concern is not addressed. CI environments that forbid postinstall remain broken.

### Recommended only as stopgap
If both A and B look infeasible before a release deadline, ship Approach C with a clear `README` note. Do not let it become the permanent answer.

---

## Decision matrix

| Criterion                                        | A (WASM) | B (JSON) | C (no-change) |
|--------------------------------------------------|----------|----------|---------------|
| Eliminates `node-gyp`                            | ✅       | ✅       | ❌            |
| Preserves SQL ergonomics                          | ✅       | ❌       | ✅            |
| Preserves on-disk artifact format                | ✅       | ❌       | ✅            |
| File-level blast radius                          | ~5       | ~30      | 0             |
| Test changes required                            | Type-only| Rewrite  | 0             |
| Engineering cost (estimated)                     | $0.30    | $1.50    | $0.00         |
| Supply-chain risk                                | Medium   | Low      | Low           |
| Forward compatibility (M6+ schema migrations)    | High     | Low      | High          |

**Recommendation: Approach A.**
