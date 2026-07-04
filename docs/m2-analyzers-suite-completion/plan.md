# Implementation Plan — M2 Analyzer Suite Completion (Phase 3 of M4-Unblock)

This plan operationalizes [`spec.md`](./spec.md). It breaks Phase 3 (M2 analyzer completion) into 5 sub-phases, each independently shippable. Each sub-phase links to its own phase document for step-by-step tasks, files, and acceptance gates.

## Phase Overview

| Sub-phase | Goal | Primary deliverable | Phase doc |
|---|---|---|---|
| **3a** | `blast-radius` analyzer + CLI wiring + L2 fixture round-trip | `src/analyzers/blast-radius.ts` works; CSV header matches §8.2; relationPath contains `leaks(registry)` | [`phase-3a-blast-radius-analyzer.md`](./phase-3a-blast-radius-analyzer.md) |
| **3b** | `layout` analyzer + skin-constants table + fixtures | `src/analyzers/layout.ts` resolves skin constants to numbers; resizer hazard exposed | [`phase-3b-layout-analyzer.md`](./phase-3b-layout-analyzer.md) |
| **3c** | `styles` analyzer + CSS fixture + specificity heuristic | `src/analyzers/styles.ts` returns globalSelectors and per-entity rows | [`phase-3c-styles-analyzer.md`](./phase-3c-styles-analyzer.md) |
| **3d** | `graph` analyzer + dot/mermaid/json exporters | `src/analyzers/graph.ts` + `exporters/{json,dot,mermaid}.ts` work; deterministic | [`phase-3d-graph-analyzer.md`](./phase-3d-graph-analyzer.md) |
| **3e** | `risk` analyzer + factors + file-rollup + `--fail-on` gate | `src/risk/{factors,file-rollup}.ts` + `src/analyzers/risk.ts` work; bands at 0/21/46/71 | [`phase-3e-risk-analyzer.md`](./phase-3e-risk-analyzer.md) |

## Sequence

```
Sub-phase 3a ──▶ Sub-phase 3b ──▶ Sub-phase 3c ──▶ Sub-phase 3d ──▶ Sub-phase 3e
   │              │                │                │                │
   │              │                │                │                └─ Final gate
   │              │                │                └─ All exporters live
   │              │                └─ CSS surface area complete
   │              └─ Numeric layout normalization
   └─ First analyzer live (uses _id-recovery helper)
```

Each sub-phase is a logical commit group (1–N atomic commits per the commit guidance in each phase doc).

## Cross-phase conventions

- **API style:** analyzers expose plain functions taking `db: Database.Database` plus the relevant args. No class wrappers. Each analyzer module exports its public API at the top of the file via named exports.
- **Naming:** `blast-radius.ts` exports `buildBlastRadius` (verb-prefix), matching the precedent of `buildDossier` / `buildEndpointTable`. Type names are `BlastRadiusResult` / `BlastRadiusRow`.
- **DB access:** raw `better-sqlite3` prepared statements inside the analyzer functions (matches `CodemodContext` style and the wrappers/dossiers/proxies pattern). Do NOT use `IndexRepository` for read-only queries — the repo class is meant for CRUD.
- **Test framework:** vitest + in-memory SQLite + byte-equivalent schema mirror. Every new `tests/unit/analyzers/*.test.ts` mirrors the schema from `tests/unit/analyzers/wrappers.test.ts` (≡ `src/index/sql/0001-init.sql`). Reuse the helper via extraction to `tests/helpers/schema-mirror.ts` in sub-phase 3a (single helper used by all subsequent tests).
- **Babel parser:** never directly use `@babel/parser`; only `parseSource(...)` from `src/scanners/parser.ts`. Analyzers in this phase do NOT re-parse source — they read findings (and a few small id-recovery regexes mirrored from `wrappers.ts`).
- **Finding ID shape:** never compute finding IDs in analyzers; read them as-is from `findings.finding_id`.
- **CLI bodies:** `try/finally` ensures `db.close()` on every exit path; `--format json|table|csv` honored per subcommand (CSV only emitted on `--csv` for blast-radius; default output for the others is JSON on non-TTY, table on TTY).
- **Error contract:** `E_NO_INDEX` (exit 5), `E_NOT_FOUND` (exit 6), `E_INVALID_ENTITY` (exit 3, matching the existing component subcommand), `E_INTERNAL` (exit 4). Errors go to stderr as `{ error: { code, message, hint } }`. **No** `E_NOT_IMPLEMENTED_M2` is left in `analyze.ts` after Phase 3.
- **Determinism:** stable sorts everywhere (rows by `risk desc, impactedId asc`; nodes by `id`; edges by `(from, kind, to)`). Snapshots compare byte-exact JSON when used.
- **Shared id-recovery helpers:** `src/analyzers/_id-recovery.ts` (≈30 LOC, **prefix `_` does not index**, no other analyzer imports it externally) carries `extractIdsFromSource(source: string): string[]` and `extractIdFromSnippet(snippet: string): string | null`. The wrappers analyzer continues to use its copies (no behavioral change to its output); new sub-phases use the helper. Documented as a "phase-3 shared utility, not promoted until needed by 4+ analyzers."
- **Entity-target resolver:** `src/analyzers/target-resolver.ts` (≈30 LOC) accepts `string` (`id:foo`, `proto:bar`, `file:src/x.js`, or a bare integer entity ID) and returns a discriminated union for the analyzer functions. Used by 3a and 3b; 3c/3d/3e either use it or accept narrower inputs.

## Architectural decisions

1. **Five analyzers, five sub-phases.** Same pattern as `m3-analyzers-cli-wiring` (3 sub-phases for 3 analyzers). Each sub-phase has a small surface and a clear AC; reviewer request on one does not block the others.

2. **Findings-based blast-radius, not relations-based.** `relations` is sparsely populated (visitors emit findings). `buildBlastRadius` walks `WX-ID-DEF` ↔ `WX-ID-REF` findings exactly as the wrappers analyzer already does for L2 detection. This is consistent with the established analyzer pattern; the relations-based path in `CodemodContext.getBlastRadius` is preserved for codemod use (M4 scope).

3. **Shared id-recovery helpers are prefixed `_`, not promoted.** The wrappers analyzer already inlines its own copies (`extractIdsFromSource`, `extractIdFromSnippet`); copying them again in `_id-recovery.ts` would create three near-identical implementations. A future cleanup phase should consolidate. **Phase-3 plan:** add the shared helper for new analyzers only; wrappers stays as-is. The duplication is documented in `wrappers.ts` JSDoc and called out as a known-limitation note.

4. **Skin constants live in `src/analyzers/skin-constants.ts`, not in `src/risk/` or `src/index/`.** They are presentation data (display numerics), not facts about the repo. The file documents the public source for each constant in its header JSDoc.

5. **`computeRisk` clamps at 5; `rollupFileRisk` clamps at 100.** Both functions are pure (no DB access); the analyzer modules thread the input through them. Tests pin boundary behavior at every edge case named in the spec.

6. **`analyze risk --fail-on` is opt-in gate behavior.** Without `--fail-on` the subcommand never exits non-zero on a finding count; with `--fail-on <n>` it exits `1` when `fileRiskScore >= n` (file mode) or `entityRisk >= n` (entity mode). Documented in `--help` and the spec.

7. **Graph exporters live in `src/analyzers/exporters/`.** Each exporter is a pure function `exportTypedGraph(g: TypedGraph): string`. Round-trip is asserted in tests for `json`; syntactic shape is asserted for `dot` and `mermaid` (don't over-test the rendering grammar).

8. **No index migrations.** `0001-init.sql` covers everything. If a downstream phase needs new columns it lands in a new migration file (`0002-...`) and is out of scope here.

9. **`_id-recovery.ts` prefix underscore.** We deliberately do not auto-import it from existing analyzers in Phase 3 to avoid blast-radius of behavioral changes. The wrappers test suite continues to pass unchanged.

10. **No `analyze risk --strategy` flag in Phase-3.** Spec §11 mentions `plan --strategy strangler`; `analyze risk --strategy` is not part of the §8 command surface. `recommendedStrategy` is computed and emitted; selecting / overriding it is M3-scope.

## Open-question answers assumed by this plan

1. **Entity-resolution scope.** A small `target-resolver.ts` helper handles `id:foo`, `proto:bar`, `file:src/x.js`, and bare integer IDs. The new subcommands use it; existing `analyze component`, `analyze wrappers`, `analyze proxies` are NOT migrated in Phase-3 (avoid regression risk). A follow-up Phase-4 ticket tracks consolidation.

2. **CSV writer.** Hand-rolled (no `csv-stringify` dep). The schema is small enough that escape-only needs are minimal (double-quote and backslash in `risk_factors`; column sep `,` is the only separator).

3. **Graph size.** Default = full graph; `--around <entity>` is the BFS filter; `--depth N` caps `--around` only. Tested on the corpus fixture; no large-repo perf claim is made in Phase 3.

4. **Phase-3 risk analyzer exit code.** Without `--fail-on`, exit 0 unconditionally. With `--fail-on <n>`, exit 1 when threshold met. `--fail-on 0` is allowed (exit 1 on any finding).

5. **Testing the fall-back default skin.** When `WX-SKIN` is absent we default to `'material'` and emit `numericResolution: 'fallback-defaults'`. Asserted in `tests/unit/analyzers/layout.test.ts`.

## Verification ladder

| Sub-phase | New tests | Regression risk | Gate |
|---|---|---|---|
| 3a | 2 unit + 1 integration | low — additive; CSV is new path | `buildBlastRadius(L2)` returns impacted set with `leaks(registry)`; `--csv` header matches §8.2 |
| 3b | 3 unit + 1 integration | low — only reads WX-LAYOUT/WX-SKIN findings | `buildLayoutModel(material skin)` returns numeric; resizer hazard exposed on the resizer fixture |
| 3c | 3 unit + 1 integration | low — only reads WX-CSS-SELECTOR/WX-CSS-PROP/WX-VIEW findings | `buildStylesReport()` returns ≥1 row; `--for` scoping returns ≥1 entity row |
| 3d | 3 unit (incl. exporters) + 1 integration | medium — new exporters | `json` round-trips; `dot`/`mermaid` start-line assertions; full-graph emission stable across two calls |
| 3e | 9 unit + 1 integration | low — pure functions | each factor token unit-tested; boundary bands at 0/21/46/71; `--fail-on` exits 1 at threshold |

## Final exit conditions

- All 5 analyzers implemented + tested.
- `dewebix analyze blast-radius`, `analyze layout`, `analyze styles`, `analyze graph`, `analyze risk` no longer return `E_NOT_IMPLEMENTED_M2`.
- L2 fixture test green (blast-radius).
- Resizer hazard test green (layout).
- Specificity + scoping tests green (styles).
- Determinism + exporter round-trip tests green (graph).
- Boundary-band tests green (risk); `--fail-on` gate exit codes correct.
- 577 existing tests remain green; new tests bring total to ≥ ~610.
- The existing `analyze component / wrappers / proxies / jet` subcommands remain unchanged (no regressions).
- `npm test` green at ≥ 610 tests.
- All five new analyzer modules honor the cross-phase conventions (no new deps, `buildFindingId` reuse, `try/finally` DB close, named exports).

## Commit guidance

Final commit history (one logical commit per task group):

```
test(fixtures): blast-radius / layout / styles fixtures (4 files)
feat(analyzers): shared _id-recovery helpers (extract id literal from source / snippet)
feat(analyzers): blast-radius findings-walk + §8.2 CSV writer
test(analyzers): blast-radius unit tests on L2 fixture + depth-cap negative
feat(commands): wire analyze blast-radius to buildBlastRadius
test(integration): analyze-blast-radius-l2 on corpus fixture

feat(analyzers): skin-constants lookup (8 skins, documented source)
feat(analyzers): layout model + numeric resolution + hazards
test(analyzers): layout unit tests on 3 fixtures (skin-numeric / resizer / fallback)

feat(analyzers): styles report (selector → viewTypes mapping; specificity heuristic)
test(analyzers): styles unit tests on CSS fixture + --for scoping

feat(analyzers): graph builder + json/dot/mermaid exporters
feat(commands): wire analyze graph (--format json|dot|mermaid; --around; --depth)
test(analyzers+integration): graph determinism + exporter shape tests

feat(risk): factors.ts (9 tokens; clamped 0..5)
test(risk): factors unit tests (one per token)
feat(risk): file-rollup.ts (§10.2 signals + band function)
test(risk): file-rollup boundary tests at 0/21/46/71
feat(analyzers+commands): risk wiring + --fail-on gate
test(integration): analyze-risk-fail-on exits at threshold
```

## File map

```
docs/m2-analyzers-suite-completion/
├── spec.md                                   # Spec (this phase's deliverable)
├── plan.md                                   # This file — master plan
├── phase-3a-blast-radius-analyzer.md         # Sub-phase 3a step-by-step
├── phase-3b-layout-analyzer.md               # Sub-phase 3b step-by-step
├── phase-3c-styles-analyzer.md               # Sub-phase 3c step-by-step
├── phase-3d-graph-analyzer.md                # Sub-phase 3d step-by-step
└── phase-3e-risk-analyzer.md                 # Sub-phase 3e step-by-step

src/analyzers/
├── blast-radius.ts                           # NEW (sub-phase 3a)
├── layout.ts                                 # NEW (sub-phase 3b)
├── styles.ts                                 # NEW (sub-phase 3c)
├── graph.ts                                  # NEW (sub-phase 3d)
├── risk.ts                                   # NEW (sub-phase 3e)
├── _id-recovery.ts                           # NEW (sub-phase 3a, shared helper)
├── skin-constants.ts                         # NEW (sub-phase 3b)
├── target-resolver.ts                        # NEW (sub-phase 3a)
└── exporters/
    ├── json.ts                               # NEW (sub-phase 3d)
    ├── dot.ts                                # NEW (sub-phase 3d)
    └── mermaid.ts                            # NEW (sub-phase 3d)

src/risk/
├── factors.ts                                # NEW (sub-phase 3e)
└── file-rollup.ts                            # NEW (sub-phase 3e)

src/commands/
└── analyze.ts                                # MODIFIED (all 5 sub-phases; replace 5 stubs)

tests/unit/analyzers/
├── blast-radius.test.ts                      # NEW (sub-phase 3a)
├── layout.test.ts                            # NEW (sub-phase 3b)
├── styles.test.ts                            # NEW (sub-phase 3c)
├── graph.test.ts                             # NEW (sub-phase 3d)
└── exporters/
      ├── dot.test.ts                         # NEW (sub-phase 3d)
      └── mermaid.test.ts                     # NEW (sub-phase 3d)

tests/unit/risk/
├── factors.test.ts                           # NEW (sub-phase 3e)
└── file-rollup.test.ts                       # NEW (sub-phase 3e)

tests/helpers/
└── schema-mirror.ts                          # NEW (sub-phase 3a; shared across new test files)

tests/integration/
├── analyze-blast-radius-l2.test.ts           # NEW (sub-phase 3a)
├── analyze-layout-skin-numeric.test.ts       # NEW (sub-phase 3b)
├── analyze-styles-coupling.test.ts           # NEW (sub-phase 3c)
├── analyze-graph-roundtrip.test.ts           # NEW (sub-phase 3d)
└── analyze-risk-fail-on.test.ts              # NEW (sub-phase 3e)

tests/fixtures/corpus/
├── app/
│   ├── layout/
│   │   ├── with-skin-constants.jsx           # NEW (sub-phase 3b)
│   │   └── resizer-layout.jsx                # NEW (sub-phase 3b)
│   └── styles/
│       └── style-coupling.jsx                # NEW (sub-phase 3c)
└── styles/
    └── webix-targeting.css                   # NEW (sub-phase 3c)
```

## Risks

Same as spec §8. Per-phase docs surface sub-phase-specific risks. The most material risk is `findings.entity_id = NULL`, which Phase-3 resolves via `entities` table lookups (mirrors the wrappers analyzer). No index migration is required.
