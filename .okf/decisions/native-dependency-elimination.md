---
title: Native Dependency Elimination Strategy
type: decision
status: active
source_files:
  - docs/archive/sqlite-replacement/plan.md
  - docs/archive/sqlite-replacement/comparison.md
  - docs/archive/sqlite-replacement/spec.md
  - package.json
  - .npmrc
tags:
  - database
  - sqlite
  - wasm
  - native-dependency
  - node-gyp
  - decision
updated_at: 2026-07-04
---
# Summary

dewebix eliminated its native `node-gyp` dependency (`better-sqlite3`) by replacing it with `sql.js` (WASM-compiled SQLite), preserving the on-disk SQLite artifact format and all SQL query semantics.

# Durable knowledge

- **Decision**: Replace `better-sqlite3@^12.11.1` with `sql.js@^1.14.1` (Approach A — WASM SQLite drop-in).
- **Why not static JSON files (Approach B)**: Engineering cost was too high (~$1.30–$2.50) for the gain. Approach B required rewriting the repository layer, FK cascade logic, atomic-write semantics, and test surfaces — none of which the WASM approach touches.
- **Why not defer (Approach C)**: The user explicitly requested the removal; deferring would not address the stated concern about restrictive environments.
- **Why not `@aspect-build/better-sqlite3-wasm`**: The npm package does not exist (`404 Not Found`). The plan's original candidate was fictitious; corrected to `sql.js`.
- **`sql.js` preserves**: 30 prepared statements, FK cascades, `.dewebix/index.db` format, 31 consumer files as type-only refactors, the SQL migration system.
- **`sql.js` changes**: WAL mode unavailable (accept default `DELETE`), async init on first load, explicit `export()` on close.
- **Migration safety**: The migration runner was refactored from `db.transaction(fn)` (better-sqlite3-specific) to explicit `BEGIN`/`COMMIT`/`ROLLBACK`, which works on all SQLite implementations.
- **No data migration**: Existing `.dewebix/index.db` files work unchanged (sql.js reads the same bytes). The change is forward- and backward-compatible.
- **Rollback**: `git revert` the commit + `pnpm install` restores `better-sqlite3`.

# Evidence

- `docs/archive/sqlite-replacement/plan.md` — full implementation plan including Phase 0 pre-flight gate
- `docs/archive/sqlite-replacement/comparison.md` — three-approach trade-off analysis (WASM, JSON, no-change)
- `docs/archive/sqlite-replacement/spec.md` — original spec for the replacement
- `package.json`: `better-sqlite3` removed, `sql.js@^1.14.1` and `@types/sql.js@^1.4.11` added
- `.npmrc`: `allowedBuildDependencies[]=better-sqlite3` removed; `enable-pre-post-scripts=true` retained
- `scripts/check-better-sqlite3.js` — deleted (no postinstall step)
- 746 tests pass (82 test files)

# Related

- `.okf/components/sqlite-wasm-adapter.md`
- `.okf/concepts/milestone-ordering.md`
- `.okf/workflows/m5-implementation-status.md`
