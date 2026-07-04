# Implementation Plan — M2 Analyzer / Rule-Visitor Layer (M4 Unblock)

This plan operationalizes [`spec.md`](./spec.md). It is split into five phases, each independently shippable and incrementally testable. Each phase links to its own phase document for step-by-step tasks, files, and acceptance gates.

| Phase | Goal | Primary deliverable | M4-unblock | Phase doc |
|---|---|---|---|---|
| 1 | Registry + first 3 M4-critical visitors | `WX-PROXY-DEF`, `WX-PROXY-URL`, `WX-AJAX` work; registry test passes | unblocks `refactor proxy` | [`phase-1-rule-registry.md`](./phase-1-rule-registry.md) |
| 2 | WX-WRAPPER + L-classification analyzer | `analyze wrappers` returns L0–L3 | unblocks `refactor wrapper` L-gate | [`phase-2-wrapper-classification.md`](./phase-2-wrapper-classification.md) |
| 3 | Full 13-visitor catalog + dossier + proxy analyzers | `analyze component` & `analyze proxies` viable | enables index-aware output | [`phase-3-full-rule-catalog.md`](./phase-3-full-rule-catalog.md) |
| 4 | CodemodContext + refactor wiring | M4 codemods take `ctx`; gate uses real classification | final M4 unblock | [`phase-4-codemod-context.md`](./phase-4-codemod-context.md) |
| 5 | M5 readiness (sweep, watch, parity, jet, layout-skeleton, help-json) | All M5 commands read the index | completes M5 unblock | [`phase-5-m5-readiness.md`](./phase-5-m5-readiness.md) |

## Sequence

```
Phase 1 ──▶ Phase 2 ──▶ Phase 3 ──▶ Phase 4 ──▶ Phase 5
  │            │            │            │            │
  │            │            │            │            └─ M5 stretch unblock
  │            │            │            └─ M4 codemods become index-aware
  │            │            └─ analyze component + proxies live
  │            └─ analyze wrappers live (gates use real classification)
  └─ registry + first visitors enable schema verification
```

Each phase is a separate commit (or commit group). M4 acceptance criteria become testable as soon as phase 4 lands; M5 acceptance as soon as phase 5 lands.

## Cross-phase conventions

- **Finding shape:** `FindingRecord` (`src/index/types.ts`); `findingId` always via `buildFindingId(inputs, repoRelPath)` (`src/util/hashing.ts`).
- **Visitor signature:** `(parseResult: ParseSuccess, source: string, ctx: VisitorContext) => Finding[]`.
- **Visitor context:** carries repo-relative path, file ID, and a stable entity-id discriminator (`string | undefined`); never opens the DB.
- **Back-compat:** existing public functions in `src/codemods/*.ts` gain an optional first arg `ctx`; default `undefined`. Existing tests stay green.
- **Test framework:** vitest + tmp dirs (pattern from `tests/integration/scanners/cache-aware.test.ts`).
- **Migrations:** none this plan. `src/index/sql/0001-init.sql` covers everything.

## Open-question answers assumed by this plan

1. **Risk module coupling** — *Inline.* `analyzers/wrappers.ts` carries `{L1:+1, L2:+2, L3:+3}` mapping locally; no `src/risk/` module is created here.
2. **analyze command wiring** — *Replace* `E_NOT_IMPLEMENTED_M2` for `analyze.component`, `analyze.wrappers`, `analyze.proxies` only. Others stay stubs (full M2 later).
3. **`sweep` command scope** — *Sync, in scope.* `src/commands/sweep.ts` is added in phase 5 with a sync path; full async streaming remains M6.
4. **Visitor data-json contract** — *Discriminated module.* New `src/rules/finding-schemas.ts` lists `(ruleId) → expected shape` as plain TS interfaces; runtime type-checks live with each visitor's unit tests.

## Verification ladder (per phase)

| Phase | New tests | Regression risk | Gate |
|---|---|---|---|
| 1 | `tests/unit/rules/registry.test.ts` + 3 visitor suites | low — registry isolated | visitors run but codemods still regex |
| 2 | `tests/unit/analyzers/wrappers.test.ts`; L0/L2 fixtures | medium — wrapper gate change | wrapper-gate logic has new code path |
| 3 | 13 visitor suites + dossier + proxies tests | medium — broader index shape | `analyze` command bodies flip from stub to real |
| 4 | `tests/unit/codemods/context.test.ts`; 4 integration codemod tests | medium — codemod signature change | `refactor.ts` builds ctx once |
| 5 | sweep end-to-end + watch incremental + parity index-aware + jet index | low — additive | regression: existing tests stay green |

## Exit conditions (full plan)

- All 17 visitors implemented + tested (3 Phase 1 + 1 Phase 2 + 13 Phase 3).
- All three analyzers implemented + tested.
- Codemods take ctx; gate uses real classification.
- `src/commands/sweep.ts` runs and populates the index.
- Existing test suite (`npm test`) green.
- `analyze wrapper L2` refuses without `--force`; `refactor wrapper L2 --force` prints blast radius.
- `refactor proxy foo --endpoints "$(dewebix analyze proxies --format json)"` round-trips.
