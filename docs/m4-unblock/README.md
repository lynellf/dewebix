# M4 Unblock — Implementation Plan

This directory operationalizes the M2 analyzer / rule-visitor layer that the M4 codemods need. Five phases land sequentially, each testable on its own.

## Documents

| File | Role |
|---|---|
| [`spec.md`](./spec.md) | Spec: deliverables, scope, architecture, acceptance criteria, open questions |
| [`plan.md`](./plan.md) | Plan: phase overview, sequence, conventions, exit conditions |
| [`phase-1-rule-registry.md`](./phase-1-rule-registry.md) | Phase 1: rule registry + WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX |
| [`phase-2-wrapper-classification.md`](./phase-2-wrapper-classification.md) | Phase 2: WX-WRAPPER visitor + `analyze wrappers` L0-L3 |
| [`phase-3-full-rule-catalog.md`](./phase-3-full-rule-catalog.md) | Phase 3: remaining visitors + dossier + proxies analyzers |
| [`phase-4-codemod-context.md`](./phase-4-codemod-context.md) | Phase 4: CodemodContext + refactor wiring |
| [`phase-5-m5-readiness.md`](./phase-5-m5-readiness.md) | Phase 5: M5 stretch (sweep, watch, parity, jet, layout-skeleton, help-json) |

## Sequence

```
phase 1 ─▶ phase 2 ─▶ phase 3 ─▶ phase 4 ─▶ phase 5
```

Phases 1–2 are immediately useful on their own (registry + first visitor + L-classifier). Phase 3 brings the full 17-visitor catalog (3 Phase 1 + 1 Phase 2 + 13 Phase 3) + analyze-component + analyze-proxies. Phase 4 wires those into M4 codemods. Phase 5 lights up M5 against the same surface.

## Carry-forward constraints

- `.okf/workflows/phase5-build-finding-id.md` — visitors must use `buildFindingId` (full §9.4 form), not the bare hash.
- `.okf/workflows/phase5-css-cache-findings.md` — cache-aware stage must preserve CSS findings alongside hashes; Phase 5 verifies this is not regressed by the visitor write step.
- `.okf/pitfalls/decorators-plugin-encoding.md` — `@babel/parser` plugin encoding stays as `[ 'decorators', { decoratorsBeforeExport: false } ]`.

## Verification ladder

```bash
# After phase 1
npm test -- --grep rules

# After phase 2
npm test -- --grep analyzers/wrappers
npm test -- --grep analyze-wrappers-lclass

# After phase 3
npm test -- --grep rules
npm test -- --grep analyze-component-dossier
npm test -- --grep analyze-proxies-verbatim

# After phase 4
npm test -- --grep codemods
npm test -- --grep codemods-context

# After phase 5 (final)
npm test -- --grep sweep-end-to-end
npm test -- --grep watch-snapshot
npm test -- --grep parity
npm test
```

## Exit conditions (final M4 unblock)

- `dewebix sweep` populates the index from a corpus fixture.
- `dewebix analyze wrappers` returns L-classification per wrapper.
- `dewebix refactor wrapper L2` (no `--force`) refuses with `E_GATING`.
- `dewebix refactor wrapper L2 --force` prints blast radius.
- `dewebix analyze proxies --format json | jq '.endpoints' | dewebix refactor proxy foo --endpoints -` round-trips.
- All 17 visitors register and emit stable finding IDs.
- No regression in existing tests.

## Out of scope (deferred)

Full M2 milestone items outside this plan: file-risk rollup, graph exporters, `brief` (10 sections), `explain` recipe loader, cookbook v1 (16 markdown files), `risk` command, deferred rules (WX-DP, WX-SYNC, WX-BIND, WX-JET), SARIF reporter, ledger round-trip — see `m2-analyzers-brief-explain.md` for the full M2 spec.

M3 / M6 work: real async streaming walker, worker pool integration, SARIF, ledger.
