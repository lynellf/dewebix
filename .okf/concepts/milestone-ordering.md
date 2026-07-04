---
title: Milestone Ordering and Dependency Pattern
type: concept
status: active
source_files:
  - docs/initial-spec.md §16, §18
  - docs/dewebix-continuation/m5-stretch.md §9
  - src/index/sqlite-adapter.ts
tags:
  - milestones
  - implementation-order
  - rule-catalog
updated_at: 2026-07-04
---
# Summary

The 26-rule catalog and milestone phases follow a strict implementation ordering: M1 (scanners) → M2 (analyzers consuming scanner facts) → M3 (planning/verification consuming analyzers) → M4 (codemods consuming everything) → M5 (stretch, experimental). Each phase depends on its predecessor's index data.

# Durable knowledge

- **M1** (scanners): Config, scanner framework, index, `init/sweep/inventory/doctor/cache`. Rules relying only on AST parsing live here.
- **M2** (analyzers): Component dossier, blast-radius, layout, proxies, styles, wrappers, graph, file-risk, `brief`, `explain`. Rules consuming other rules' output live here.
- **M3** (plan/verify): `plan`, ledger (`mark/status/todos`), `verify` family (`no-webix/contract/project`), SARIF. Depends on analyzer output.
- **M4** (codemods): `scaffold`, `ids`, `proxy`, `template`, `wrapper`, plus conservative helpers. Depends on all prior phases.
- **M5** (stretch, experimental): Watch mode, Jet deep-dive, parity stubs, experimental-layout-skeleton, JSON help. No formal acceptance gate per spec §18.
- Cross-milestone consumers always read from the SQLite index (backed by sql.js WASM, not the native better-sqlite3); they never re-parse source files unless writing (codemods re-parse at mutation time). The WASM adapter at `src/index/sqlite-adapter.ts` preserves the `.dewebix/index.db` format and all SQL semantics.
- Stretch scope is discretionary — pick highest-value items.

# Evidence

- `docs/initial-spec.md` §18 defines M1-M5 milestone scope.
- `docs/initial-spec.md` §16 guides implementation order: "scanners... analyzers... codemods".
- `docs/dewebix-continuation/m5-stretch.md` §9 explicitly documents this ordering pattern as durable knowledge.
- `docs/dewebix-continuation/m5-stretch.md` §0 confirms: "Stretch scope is discretionary."

# Related

- `.okf/concepts/codemod-safety-defaults.md`
- `.okf/pitfalls/decorators-plugin-encoding.md`
- `.okf/components/sqlite-wasm-adapter.md`
- `.okf/decisions/native-dependency-elimination.md`