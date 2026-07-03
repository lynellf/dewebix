# M1 Plan — Overview

This is the navigation document. The actual implementation steps live in
seven phase files, listed below. Read this first to understand the ordering
and dependencies; jump into a phase file only when implementing that phase.

## Goal recap

Build the `dewebix` CLI such that on any Webix codebase, `dewebix init && dewebix sweep`
produces a deterministic SQLite index of *structural* Webix constructs (the 7 M1
rules) and `dewebix inventory` answers questions with that index. M1 is a
**slice** of the canonical spec — see `spec.md` for what is and isn't in scope.

## Phase dependency graph

```
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 1: Tool Bootstrap                                     │
  │  - npm/TS/vitest/eslint/prettier/CI scaffolding             │
  │  - bin entry + global --help/--version                      │
  └──────────────────────────┬──────────────────────────────────┘
                             │
                             ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 2: Configuration & init                               │
  │  - config schema + loader                                   │
  │  - `init` command (probe + write config, idempotent)        │
  └──────────────────────────┬──────────────────────────────────┘
                             │
                             ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 3: Index Store                                        │
  │  - better-sqlite3 + DDL from spec §7.1 (M1 subset)          │
  │  - migrations runner + schema_version in meta               │
  │  - file-hash cache for incremental scans                    │
  └──────────────────────────┬──────────────────────────────────┘
                             │
                             ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 4: Scanner Framework                                  │
  │  - file walker honoring include/exclude + .gitignore        │
  │  - parser abstraction (babel w/ plugins + regex fallback)   │
  │  - worker pool for parallel scanning                        │
  │  - cache-aware skip on unchanged files                      │
  └──────────────────────────┬──────────────────────────────────┘
                             │
                             ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 5: Rule Visitors                                      │
  │  - rule registry + stable-id hashing                        │
  │  - the 7 M1 rules (WX-IMPORT, WX-UI-ROOT, WX-VIEW,          │
  │    WX-ID-DEF, WX-ID-REF, WX-CSS-SELECTOR, WX-COLLECTION)   │
  │  - stubs for the 19 deferred rules (in registry, no output)│
  └──────────────────────────┬──────────────────────────────────┘
                             │
                             ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 6: Commands & Reporters                               │
  │  - sweep / inventory / doctor / cache clear                 │
  │  - JSON envelope + CSV + table reporters                    │
  │  - global flag plumbing (--format, --fields, --quiet, ...)  │
  │  - stubs for out-of-scope commands that emit                │
  │    `not implemented in M1` JSON-error envelope              │
  └──────────────────────────┬──────────────────────────────────┘
                             │
                             ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Phase 7: Fixtures & Snapshot Tests                          │
  │  - tests/fixtures/corpus/ (the 6-fixture M1-lite corpus)    │
  │  - recall-audit integration test                            │
  │  - snapshot tests for all reporters                         │
  │  - coverage gates + CI wiring                               │
  └─────────────────────────────────────────────────────────────┘
```

Each phase ends with a green test run and a **Checkpoint** entry below.

## Checkpoints (after each phase)

- **CP-1 (post Phase 1):** `npm install && npm run build && npm test && node dist/bin/dewebix.js --version` works.
- **CP-2 (post Phase 2):** `dewebix init` on a freshly-created empty directory writes a valid config; on a second run is idempotent.
- **CP-3 (post Phase 3):** Programmatic insert/query round-trip tests pass; `meta.schema_version` is set; migration runner upgrades from v0 to v1 (dry-tested).
- **CP-4 (post Phase 4):** Walking the corpus with `--incremental` skips all unchanged files; parser failures don't crash; the regex fallback scanner handles CSS files and the intentionally-broken `legacy/old.min.js`.
- **CP-5 (post Phase 5):** Each of the 7 M1 rules has at least 3 unit tests; rule registry's 19 deferred rules are present but emit zero findings.
- **CP-6 (post Phase 6):** `dewebix sweep` and `dewebix inventory` produce deterministic, snapshot-stable JSON output; `dewebix doctor` returns sane exit codes.
- **CP-7 (post Phase 7):** All M1 acceptance criteria in `spec.md` §4 are met; CI is green; README is updated.

## Parallel work opportunities

Most of M1 is sequential (foundations first). Limited parallelism:

- During Phase 4: parser abstraction and regex fallback can be two developers' work in parallel — agreed interface at the start of Phase 4.
- During Phase 6: reporting formats (JSON, CSV, table) can be implemented in parallel once the envelope types are pinned in Phase 6's first task.
- Phase 7 fixtures and Phase 6 snapshot tests are partially parallel — fixtures must exist before snapshot tests can run, but fixture *creation* can begin during Phase 5 once the rule set is fixed.

## Cross-cutting concerns (apply to every phase)

- **Determinism.** No timestamps in `results`. Stable sorts on every list. JSON envelope `generatedAt` is the only timestamp and it is excluded from snapshot comparison.
- **Safety (§16).** No writes outside the repo root; respect `.gitignore`; parse failures → skipped files (never fatal); generated files carry `@generated` header (none expected in M1 except optional `init` config comment).
- **Tests per phase.** Each phase ends with a green test run. Coverage gates (Phase 7) enforced in CI from the moment the gate is added — not retroactively.
- **Atomic commits.** Each phase lands as multiple atomic commits following `git-workflow-and-versioning` — see commit guidance in each phase file.

## Out-of-scope reminders

The 19 deferred rules, the layout model, the proxy model, the wrapper leakage classification, the risk model, the ledger, and all codemods are **explicitly not in M1**. See `spec.md` §5. The implementer must not expand M1 to include them; if asked to, raise it back to the planner.

## Phase files

1. `phase-1-tool-bootstrap.md`
2. `phase-2-config-and-init.md`
3. `phase-3-index-store.md`
4. `phase-4-scanner-framework.md`
5. `phase-5-rule-visitors.md`
6. `phase-6-commands-and-reporters.md`
7. `phase-7-fixtures-and-tests.md`
