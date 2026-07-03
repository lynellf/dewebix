# Continuation Plan — Navigation

This is the navigation document. The actual implementation steps live in the
phase files under this directory. Read this first to understand ordering and
dependencies; jump into a phase file only when implementing that phase.

## Goal recap

Land every remaining milestone of `dewebix`:

1. **Finish M1** — phases 3 through 7 from `docs/archive/dewebix-m1/plan.md` so that M1 acceptance gates AC-1 … AC-12 are met.
2. **Implement M2** — analyzers + file-risk roll-up + brief + explain + cookbook v1.
3. **Implement M3** — plan + ledger + verify family + SARIF.
4. **Implement M4** — codemods (scaffold, ids, proxy, template, wrapper, helpers).
5. **Land M5 (stretch)** — experimental layout skeleton, watch mode, parity-test stub generation, Jet deep-dive.

## Phase dependency graph

```
                  ┌─────────────────────────────────────────────────────────────┐
                  │ M1 — finish (archive spec.md §4 AC-1 .. AC-12)            │
                  └─────────────────────────────────────────────────────────────┘

  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m1-phase-3 — Index Store                                                    │
  │   better-sqlite3 + DDL (0001-init.sql per §7.1 M1-subset)                   │
  │   + migrations runner + meta.schema_version; typed repo; hash cache          │
  └────────────────────────────┬────────────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m1-phase-4 — Scanner Framework                                              │
  │   file walker (.gitignore + include/exclude)                                │
  │   @babel/parser abstraction + plugin set                                    │
  │   css-scanner + legacy-scanner + worker pool                                │
  │   cache-aware orchestration + stable-id hash utility                        │
  └────────────────────────────┬────────────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m1-phase-5 — Rule Visitors                                                  │
  │   rule registry + 7 M1 rules (WX-IMPORT, WX-UI-ROOT, WX-VIEW, WX-ID-DEF,    │
  │   WX-ID-REF, WX-CSS-SELECTOR, WX-COLLECTION) + 20 deferred-rule stubs       │
  └────────────────────────────┬────────────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m1-phase-6 — Commands & Reporters (M1 subset)                               │
  │   sweep / inventory / doctor / cache clear                                  │
  │   JSON envelope + CSV + table reporters                                     │
  │   global flags plumbing on existing commander scaffold                      │
  └────────────────────────────┬────────────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m1-phase-7 — Fixtures & Snapshot Tests                                      │
  │   tests/fixtures/corpus/ (M1-lite; ~6 fixtures)                             │
  │   recall-audit + snapshot tests + coverage gates in CI                       │
  └─────────────────────────────────────────────────────────────────────────────┘
                              green = M1-DONE
                                │
                                ▼
                  ┌───────────────────────────────────────────┐
                  │ M2 — Analyzers + Brief + Risk + Cookbook  │
                  └───────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m2-analyzers-brief-explain                                                 │
  │   8 new analyze* commands (component, blast-radius, layout, proxies,         │
  │     styles, wrappers, graph, risk)                                          │
  │   brief (10 sections per §8.3)                                              │
  │   explain (rules / findings / recipes) + cookbook v1                        │
  │   file-risk roll-up (§10.2) + risk matrix CSV (§8.2); risk model in 1 mod   │
  │   16 additional rule visitors land here (the deferred 20 minus 4 that        │
  │     land in M3/M4; includes WX-WRAPPER + WX-LAYOUT per BLOCKING-2/4 fix)   │
  │   fixture corpus grows to support new rules                                │
  └─────────────────────────────────────────────────────────────────────────────┘
                              green = M2-DONE
                                │
                                ▼
                  ┌───────────────────────────────────────────┐
                  │ M3 — Plan + Ledger + Verify + SARIF      │
                  └───────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m3-plan-ledger-verify                                                       │
  │   plan [--waves] topological ordering + L3 co-wave + cycles                 │
  │   ledger (.dewebix/state.json) + mark / status / todos                      │
  │   verify no-webix / verify contract / verify project                        │
  │   SARIF 2.1.0 emitter                                                       │
  │   remaining rule visitors land here as needed (sync, bind, DP, …)          │
  └─────────────────────────────────────────────────────────────────────────────┘
                              green = M3-DONE
                                │
                                ▼
                  ┌───────────────────────────────────────────┐
                  │ M4 — Codemods                              │
                  └───────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m4-codemods                                                                 │
  │   refactor scaffold / ids / proxy / template / wrapper                      │
  │   conservative helpers (annotate, extract-data-fetch, …)                    │
  │   codemod parity tests; L0/L2 fixture gating                                │
  │   wrapper codemod consumes WX-WRAPPER realized in M2 (no M4 re-impl)       │
  │   recast + postcss + parse5 integrated                                      │
  └─────────────────────────────────────────────────────────────────────────────┘
                              green = M4-DONE
                                │
                                ▼
                  ┌───────────────────────────────────────────┐
                  │ M5 (stretch) — watch / jet / stubs        │
                  └───────────────────────────────────────────┘
                               │
                               ▼
  ┌─────────────────────────────────────────────────────────────────────────────┐
  │ m5-stretch                                                                  │
  │   experimental-layout-skeleton codemod (guarded)                            │
  │   watch mode (re-scan on file change)                                       │
  │   parity-test stub generation (Playwright skeletons emitted, not run)       │
  │   Jet deep-dive (analyze jet-viewers, jet routes)                           │
  └─────────────────────────────────────────────────────────────────────────────┘
                              green = M5-DONE (stretch)
```

## Sequencing strategy — maximize early verification

1. **M1 phases run strictly in numerical order.** Each phase ends with a green `npm test`, and the next phase consumes the prior phase's contracts.
2. **Parallel opportunities inside M1 (limited):** phases 4 and 6 can share implementation tasks (parser-plugin set and JSON envelope types are both types-only, no runtime overlap).
3. **M2's analyzers can land in parallel only after the rule visitor set is complete.** We surface the 16 deferred rule visitors as part of M2-phase-1 since they're prerequisites for analyzers. Layout / proxy / wrappers / styles analyzers come after their respective auxiliary modules land.
4. **M3 plan + ledger are independent of M3 verify + SARIF.** They can be split into two commits but land in one phase file because tests must verify the integration.
5. **M4 codemods can be implemented in `--mode` order:** scaffold first (it needs analyze/plan output), then ids, then proxy, then template, then wrapper.
6. **M5 is intentionally last.** Spec labels it stretch; none of M5's deliverables gate any lower milestone's acceptance.

## Verification gates per milestone

| Milestone | Verification                                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| M1        | `npm ci && npm run lint && npm test && npm run build` green; recall-audit green; coverage thresholds hit; AC-1 … AC-12 satisfied.     |
| M2        | `brief --check-sections` green (10 sections); risk-consistency test green; L2 fixture's hidden referrer found; L0 fixture's skin constants numeric; blast-radius CSV schema check passes. |
| M3        | `plan --waves` on corpus has L3 cluster intact; `verify no-webix` exits 0/1/3 correctly; SARIF validates against schema 2.1.0; ledger round-trip green. |
| M4        | dry-run/write parity test green; L0 fixture contract baseline/post empty diff; L2 fixture wrapper without `--force` refuses.             |
| M5        | Manual smoke (per spec: M5 has no formal acceptance gate); `experiments/` directory added to demonstrate.                                |

## Per-phase checkpoints (mirroring archive `plan.md`)

- **CP-M1.3 (post phase 3):** Programmatic insert/query round-trips pass; `meta.schema_version === '1'`; cascade works.
- **CP-M1.4 (post phase 4):** Walking the corpus respects `.gitignore`; parser fails gracefully on `legacy/old.min.js`; worker pool doesn't deadlock; cache-aware re-run skips all files.
- **CP-M1.5 (post phase 5):** Each M1 rule has ≥ 3 unit tests; deferred rule stubs are present in registry with zero findings.
- **CP-M1.6 (post phase 6):** `sweep`/`inventory` produce snapshot-stable output; `doctor` and `cache clear` return sane exit codes; bin commands no longer emit `E_NOT_IMPLEMENTED_M1` for M1 commands.
- **CP-M1.7 (post phase 7):** All 12 ACs of `archive/dewebix-m1/spec.md` §4 are met; CI green; README has usage examples.
- **CP-M2:** §17 acceptance M2 fully demonstrated.
- **CP-M3:** §17 acceptance M3 fully demonstrated.
- **CP-M4:** §17 acceptance M4 fully demonstrated.
- **CP-M5:** manual smoke + tests passing; spec §18 M5 row considered satisfied to the extent possible without application runtime.

## Cross-cutting reminders

- **Determinism.** No timestamps in `results`. Stable sorts on every list. JSON envelope `generatedAt` is the only timestamp and excluded from snapshot comparison.
- **Safety (§16).** No writes outside repo root; `.gitignore` respected; parse failures → skipped files (never fatal); generated files carry `@generated by dewebix <version>` header (M4+; nowhere before).
- **Back-compat.** Index DDL extends only via migrations; config keys added with defaults; CLI commands added without removing existing ones.
- **Tests per phase.** Each phase ends green. Coverage gates enforced from the moment they apply — not retroactively.
- **Atomic commits.** Each phase lands as multiple atomic commits following conventional prefixes.

## Cross-phase rule-supersedes map (BLOCKING-2 / BLOCKING-3 reconciliation)

Phase-5 creates 20 deferred-rule stubs. Each stub is a **placeholder** that the later phase supersedes by deleting the stub file and shipping a real visitor at `src/rules/wx-<id>.ts`. The authoritative supersedes map lives in `m1-phase-5-rule-visitors.md` §2 (file-level decomposition comments) and is cross-asserted by `tests/unit/rules/registry.test.ts`.

| Milestone | Stubs superseded (count)                                                                                                                                                              | Stubs remaining after milestone |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| M1 (end)  | 0 (none — all 20 still stubs)                                                                                                                                                          | 20 stubs                        |
| M2 (end)  | WX-EVENT, WX-TEMPLATE, WX-CSS-PROP, WX-SKIN, WX-HTML-HELPER, WX-LOCALE, WX-MISC-GLOBAL, WX-WRAPPER, WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX, WX-PROTO, WX-PROTO-USE, WX-ID-REF-MEMBER, WX-EVENT-HANDLER, WX-LAYOUT (16) | 4 stubs                         |
| M3 (end)  | WX-DP, WX-SYNC, WX-BIND (3)                                                                                                                                                            | 1 stub                          |
| M4 (end)  | WX-JET (1)                                                                                                                                                                            | 0 stubs                         |

> **Notable cross-phase moves** (resolved by plan-reviewer-b's BLOCKING-2 / BLOCKING-4 concerns):
>
> - **`WX-WRAPPER`** moved from M4 → **M2** because M2's `analyze wrappers` command and `brief`'s "first-target pick matches lowest-file-risk sealed candidate" acceptance gate both require the §6.2 four detection heuristics + L0–L3 classification that WX-WRAPPER computes. M4's previous Task M4.8 ("`WX-WRAPPER` full realization") is **deleted** from `m4-codemods.md`; M4's `refactor wrapper` codemod consumes the M2-realized rule rather than re-implementing it.
> - **`WX-LAYOUT`** moved from unassigned → **M2** for the symmetric reason: M2's `analyze layout` command requires §6.3's normalized layout tree builder. Pre-empting the same kind of unsatisfiable-acceptance-gate issue that BLOCKING-4 flagged.
> - **`WX-PROTO` / `WX-PROTO-USE`** explicitly noted in Phase-5 §2 as placeholders superseded by M2 (resolves BLOCKING-3 ambiguity).

The 4 remaining stubs at end-of-M2 (`WX-DP`, `WX-SYNC`, `WX-BIND`, `WX-JET`) are the source-of-truth list for the M3 and M4 phase files to consume — no rule ID may appear in a milestone's "land" list that isn't on the corresponding supersedes row above.

## Phase files

1. `m1-phase-3-index-store.md`
2. `m1-phase-4-scanner-framework.md`
3. `m1-phase-5-rule-visitors.md`
4. `m1-phase-6-commands-and-reporters.md`
5. `m1-phase-7-fixtures-and-tests.md`
6. `m2-analyzers-brief-explain.md`
7. `m3-plan-ledger-verify.md`
8. `m4-codemods.md`
9. `m5-stretch.md`
