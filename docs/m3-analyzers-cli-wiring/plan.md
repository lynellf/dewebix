# Implementation Plan — M3 Analyzers + `analyze` CLI Command Wiring

This plan operationalizes [`spec.md`](./spec.md). It breaks Phase 2 (M3) of the M4-unblock into 3 sub-phases, each independently shippable. Each sub-phase links to its own phase document for step-by-step tasks, files, and acceptance gates.

## Phase Overview

| Sub-phase | Goal | Primary deliverable | Phase doc |
|---|---|---|---|
| **2a** | Wrappers L0–L3 classifier + corpus fixtures | `src/analyzers/wrappers.ts` works; L0/L1/L2 verified | [`phase-2a-wrappers-analyzer.md`](./phase-2a-wrappers-analyzer.md) |
| **2b** | Dossiers + proxies analyzers + their fixtures | `src/analyzers/{dossiers,proxies}.ts` work; verbatim `transformBody` verified | [`phase-2b-dossiers-proxies-analyzers.md`](./phase-2b-dossiers-proxies-analyzers.md) |
| **2c** | `analyze` CLI wiring + round-trip integration | `dewebix analyze {component,wrappers,proxies}` works; round-trip test green | [`phase-2c-cli-wiring.md`](./phase-2c-cli-wiring.md) |

## Sequence

```
Sub-phase 2a ──▶ Sub-phase 2b ──▶ Sub-phase 2c
   │                 │                 │
   │                 │                 └─ Full M4 unblock closure:
   │                 │                    sweep → analyze → refactor gate
   │                 └─ All 3 analyzers implemented + tested
   └─ First analyzer live; CLI still stubs (E_NOT_IMPLEMENTED_M2)
```

Each sub-phase is a logical commit group (may be 1–N atomic commits per the commit guidance in each phase doc).

## Cross-phase conventions

- **API style:** analyzers expose plain functions taking `db: Database.Database` plus the relevant args. No class wrappers. Each analyzer module exports its public API at the top of the file via named exports.
- **Naming:** analyzer-side `ClassifierLevel` (avoids collision with codemod-side `WrapperLevel`). Both string unions are interchangeable values.
- **DB access:** use raw `better-sqlite3` prepared statements inside the analyzer functions (matches `CodemodContext` style). Do NOT use `IndexRepository` for read-only queries — the repo class is meant for CRUD.
- **Test framework:** vitest + tmp dirs (`mkdtempSync(join(tmpdir(), 'dewebix-...'))`), matching `tests/integration/sweep-end-to-end.test.ts`.
- **Babel parser:** never directly use `@babel/parser`; only `parseSource(...)` from `src/scanners/parser.ts` (which applies the frozen `BABEL_PARSER_OPTIONS`).
- **Finding ID shape:** never compute finding IDs in analyzers; read them as-is from `findings.finding_id`.
- **CLI bodies:** `try/finally` ensures `db.close()` on every exit path; `--format json|table` flag honored (default: `json` on non-TTY, `table` on TTY).
- **Error contract:** `E_NO_INDEX` (exit 5), `E_NOT_FOUND` (exit 6), `E_INTERNAL` (exit 4). Errors go to stderr as `{ error: { code, message, hint } }`.

## Architectural decisions

1. **Analyzers as plain functions, not classes.** Plain functions are simpler to test (no `new`) and match the established `CodemodContext` query pattern (which is class-based only because it carries state). Analyzers are stateless.
2. **`buildDossier` is additive, not a replacement for `CodemodContext.getDossier`.** The simpler `getDossier` shape is consumed by codemods (already-landed). The spec §8.1 shape from `buildDossier` is for the CLI's richer output. Future cleanup can consolidate.
3. **L3 returns `'unknown'` until WX-DP/SYNC/BIND ship.** This is the documented Phase 2 behavior, matching the senior plan. The `data-entangled-wrapper.jsx` fixture explicitly tests this.
4. **Verbatim `transformBody` round-trips through the DB.** The visitor captures the source slice; the analyzer reads `data_json.transformBody` and emits unchanged. No parsing/regex in the analyzer.
5. **CLI bodies open the DB with `openStore(dbPath)`.** This re-applies PRAGMAs and runs migrations. We do NOT support a `--no-auto-index` shortcut for analyze — the user must run `dewebix sweep` first. The CLI exits 5 with `E_NO_INDEX` if the DB file is missing.

## Open-question answers assumed by this plan

1. **`dossiers.ts` shape divergence.** Coexist (additive). Codemods continue using `CodemodContext.getDossier` (the simpler shape). `buildDossier` returns the spec §8.1 shape. (Per spec §9 Q1.)
2. **L1 heuristic.** Conservative bias: `useImperativeHandle` heuristic fired ⇒ L1, even if no external ref. (Per spec §9 Q2.)
3. **`analyze proxies` default.** `listEndpoints(db)` returns all proxies when no `--name` is given. (Per spec §9 Q3.)

## Verification ladder

| Sub-phase | New tests | Regression risk | Gate |
|---|---|---|---|
| 2a | `tests/unit/analyzers/wrappers.test.ts` (6 tests) + 4 wrapper fixtures + 1 corpus app dir | low — analyzer reads only | wrappers analyzer passes unit tests on corpus; CLI still emits `E_NOT_IMPLEMENTED_M2` for `analyze wrappers` |
| 2b | `tests/unit/analyzers/{dossiers,proxies}.test.ts` (8 tests) + 1 proxy fixture | low — same shape as 2a | dossiers + proxies analyzers pass unit tests; CLI still emits `E_NOT_IMPLEMENTED_M2` for `analyze {component,proxies}` |
| 2c | 3 integration tests + 1 round-trip test + 1 sweep-end-to-end extension | medium — CLI body changes | `analyze wrappers`, `analyze component <id>`, `analyze proxies` work end-to-end on corpus; `analyze blast-radius` and other 4 stubs still emit `E_NOT_IMPLEMENTED_M2`; `npm test` green at 544+ |

## Final exit conditions

- All 3 analyzers implemented + tested (≥6 unit tests total).
- `analyze component`, `analyze wrappers`, `analyze proxies` no longer return `E_NOT_IMPLEMENTED_M2`.
- L0/L1/L2 verified on corpus fixtures; L3 returns `'unknown'` (documented).
- Verbatim `transformBody` reproduction verified by `tests/integration/analyze-proxies-verbatim.test.ts`.
- Round-trip test (`sweep → analyze → refactor gate`) green.
- 544 existing tests still pass; new tests bring total to ≥563.
- The 5 remaining analyze subcommands still emit `E_NOT_IMPLEMENTED_M2` (regression check).

## Commit guidance

Final commit history (one logical commit per task group):

```
test(fixtures): L0/L1/L2/L3 wrapper fixtures + orders-consumer reference
feat(analyzers): wrappers L0-L3 classifier (classifyOne / classifyAll)
test(analyzers): wrappers unit tests on corpus fixtures

test(fixtures): cachedRest proxy fixture
feat(analyzers): entity dossier builder (buildDossier, spec §8.1 shape)
test(analyzers): dossiers unit tests

feat(analyzers): proxy endpoint table builder + verbatim transform body
test(analyzers): proxies unit tests (incl. byte-equality)

feat(commands): wire analyze component / wrappers / proxies to real impls
test(integration): analyze-wrappers-lclass on corpus fixture
test(integration): analyze-component-dossier on corpus fixture
test(integration): analyze-proxies-verbatim on corpus fixture
test(integration): sweep-to-analyze round-trip
test(integration): extend sweep-end-to-end to assert M2 visitor writes
```

## File map

```
docs/m3-analyzers-cli-wiring/
├── spec.md                                   # Spec (this phase's deliverable)
├── plan.md                                   # This file — master plan
├── phase-2a-wrappers-analyzer.md             # Sub-phase 2a step-by-step
├── phase-2b-dossiers-proxies-analyzers.md    # Sub-phase 2b step-by-step
└── phase-2c-cli-wiring.md                    # Sub-phase 2c step-by-step

src/analyzers/
├── wrappers.ts                               # NEW (sub-phase 2a)
├── dossiers.ts                               # NEW (sub-phase 2b)
└── proxies.ts                                # NEW (sub-phase 2b)

src/commands/
└── analyze.ts                                # MODIFIED (sub-phase 2c)

tests/unit/analyzers/
├── wrappers.test.ts                          # NEW (sub-phase 2a)
├── dossiers.test.ts                          # NEW (sub-phase 2b)
└── proxies.test.ts                           # NEW (sub-phase 2b)

tests/integration/
├── analyze-wrappers-lclass.test.ts           # NEW (sub-phase 2c)
├── analyze-component-dossier.test.ts         # NEW (sub-phase 2c)
├── analyze-proxies-verbatim.test.ts          # NEW (sub-phase 2c)
└── sweep-to-analyze-roundtrip.test.ts        # NEW (sub-phase 2c)

tests/fixtures/corpus/app/
├── wrappers/
│   ├── sealed-wrapper.jsx                    # NEW (sub-phase 2a)
│   ├── instance-leaky-wrapper.jsx            # NEW (sub-phase 2a)
│   ├── registry-leaky-wrapper.jsx            # NEW (sub-phase 2a)
│   ├── orders-consumer.jsx                   # NEW (sub-phase 2a)
│   └── data-entangled-wrapper.jsx            # NEW (sub-phase 2a)
└── proxies/
    └── custom-proxy.js                       # NEW (sub-phase 2b)
```

## Risks

Same as spec §8. See per-phase docs for sub-phase-specific risks.