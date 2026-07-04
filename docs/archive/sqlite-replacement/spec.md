# Spec — Replace SQLite Native Dependency

**Status:** Draft
**Date:** 2026-07-04
**Author:** mid-level-planner
**Target sprint:** M6 (post-M5 stretch)

---

## 0. Background

The user request:

> "May we replace the dependency on SQLite with static output files? I'm worried its inclusion will prevent installation of this package in more restrictive environments given its reliance on `node-gyp`."

`dewebix` currently depends on `better-sqlite3@^12.11.1`, which bundles a C++ add-on built via `node-gyp` at install time. The repository's `.npmrc` already opts in to build scripts (`allowedBuildDependencies[]=better-sqlite3`) and a `postinstall` smoke-check (`scripts/check-better-sqlite3.js`) exists. This works for most development environments but excludes:

- CI/CD pipelines that pin to prebuilt-only npm/pnpm configs.
- Air-gapped or minimal runtime containers.
- Environments behind corporate proxies that block prebuild downloads.
- LTS systems where prebuilt binaries don't match the runtime ABI.

## 1. Goals

1. **Eliminate `node-gyp` from the install path.** A `pnpm install --frozen-lockfile` (or npm equivalent) must succeed without compiling C++ code, fetching prebuilt binaries, or running postinstall scripts tied to native compilation.
2. **Preserve the existing index/store architecture.** The analyzer + codemod pipeline reads from a queryable index today; that contract must not change.
3. **Preserve the on-disk artifact format.** `.dewebix/index.db` must remain a single SQLite database file that downstream tools (SARIF exports, parity, ledger) can still locate without code changes.
4. **Preserve all existing tests and behaviour.** The 12 currently-touching-DB test files must continue to pass without rewriting.
5. **Stay within engineering budget.** The chosen path should not require multi-sprint restructuring. The current run has ~$14.96 budget remaining.

## 2. Non-goals

- We are **not** redesigning the schema. `src/index/sql/0001-init.sql` stays as-is.
- We are **not** introducing a new query language or ORM. The SQL surface (30+ prepared statements in `src/index/repo.ts` and `src/codemods/context.ts`) stays.
- We are **not** touching the unrelated JSON-on-disk files (`.dewebix/hash-cache.json`, `.dewebix/state.json`).
- We are **not** rewriting the rule-visitor or analyzer logic.
- We are **not** adding new features to the index schema (no second migration until we know WASM is stable).

## 3. Constraints

| Constraint                                                | Source                                                 |
|-----------------------------------------------------------|--------------------------------------------------------|
| `better-sqlite3` is synchronous via prepared statements.  | `src/index/repo.ts`, `src/codemods/context.ts`         |
| Two PRAGMAs enforced on every connection.                 | `src/index/store.ts`: `foreign_keys=ON`, `journal_mode=WAL` |
| Only `sweep` writes; every other command is read-only.    | `.okf/concepts/milestone-ordering.md`; sweep.ts        |
| Migration runner reads `.sql` files from `src/index/sql/` | `src/index/migrations.ts`                              |
| The CLI is single-process (no concurrent multi-handle WAL readers) | `src/bin/dewebix.ts`                          |
| `node >= 20` engine requirement.                          | `package.json`                                         |
| 12 test files instantiate or query the DB directly.       | inventory                                                |

## 4. Success criteria

- `pnpm install` from a clean checkout completes with **no** postinstall script execution against `better-sqlite3`.
- `package.json` lists zero packages requiring native compilation. (Audit: `pnpm why better-sqlite3` returns "not found".)
- `dewebix sweep`, `dewebix analyze blast-radius`, `dewebix analyze graph`, `dewebix parity`, and `dewebix refactor scaffold` all run end-to-end against a fixture repo and produce byte-identical (or JSON-diff-equivalent) output vs. pre-change baseline.
- All 741+ existing tests pass after the swap.
- A new integration test confirms: package install on a sandboxed, build-script-disabled environment succeeds and produces a working binary.
- README updated to state: "No native compilation required."

## 5. Risks

| Risk                                                                  | Likelihood | Severity | Mitigation                                                                                          |
|-----------------------------------------------------------------------|-----------|----------|-----------------------------------------------------------------------------------------------------|
| WASM-based SQLite package is unmaintained / abandoned                 | Medium    | High     | Pin in lockfile; have Option B (JSON files) as a documented fallback path                          |
| WASM SQLite doesn't support WAL journal mode                          | High      | Low      | Single-process CLI doesn't need cross-handle isolation; switch to `journal_mode=DELETE` (default)   |
| WASM SQLite package adds 500 KB–2 MB to install size                  | High      | Low      | Acceptable; only installed once                                                                    |
| Async-only APIs break our synchronous call sites                       | Medium    | Medium   | Verify sync API in candidate package; otherwise wrap in `node:worker_threads`                      |
| FK cascade semantics diverge from native SQLite                       | Low       | Medium   | Add a regression test mirroring `tests/integration/index/cascade.test.ts`                          |
| Underlying schema file requires byte-equivalent execution on WASM     | Low       | Low      | `db.exec(sqlString)` works in sql.js-based builds; verify in smoke test                            |

## 6. Acceptance verification

1. `pnpm install --frozen-lockfile` from a scratch checkout succeeds with `enable-pre-post-scripts=false`.
2. `node -e "require('better-sqlite3')"` exits with `MODULE_NOT_FOUND`.
3. `npm view @aspect-build/better-sqlite3-wasm version` (or chosen package) returns a usable release.
4. `pnpm test` runs the full suite to green.
5. `dewebix sweep && dewebix analyze graph && dewebix analyze blast-radius --depth 3` against the existing fixtures produces non-empty output.
6. Sandbox CI run on `pnpm-install --ignore-scripts=true` succeeds (manual gate).
7. The README's "Requirements" section no longer lists C++ toolchain.

---

## 7. Open questions for overseer

1. **Pick the WASM implementation.** Two candidates: `@aspect-build/better-sqlite3-wasm` (closer to native API but third-party maintained) and `sql.js` (official sql.js WASM, requires manual save/load). The plan defaults to `@aspect-build/better-sqlite3-wasm` because its API surface matches `better-sqlite3` 1:1.
2. **Approve abandoning native performance parity.** Native SQLite's better prepared-statement cache and in-process page cache are noticeable only on very large repos (10K+ files). For Webix migration corpora (typically <2K files), WASM performance is acceptable. Approve this trade-off explicitly?

---
