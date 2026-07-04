# Spec — M2 Analyzer / Rule-Visitor Layer (M4 Unblock)

## 0. What I Found

- **Index substrate exists.** `src/index/{store,migrations,types,hash-cache,repo}.ts` + `sql/0001-init.sql` give SQLite facts (files/entities/relations/findings). M1 DDL covers everything this layer needs; no schema migration is required.
- **Hashing is correct.** `src/util/hashing.ts` exports both `findingIdHash` (8-char) and `buildFindingId` (full §9.4 form). Per `.okf/workflows/phase5-build-finding-id.md`, **rule visitors must call `buildFindingId(inputs, repoRelPath)`**, not the bare hash.
- **Scanners exist, visitors do not.** `src/scanners/{parser,walk,cache-aware,css-scanner,legacy-scanner,worker-pool}.ts` walk + parse but do not run rule visitors. `src/rules/` is empty by design (README-only).
- **Codemods are index-blind.** `src/codemods/{scaffold,ids,proxy,template,wrapper}.ts` re-read source with regex/strings. They do not query the SQLite index; they have no entity or wrapper awareness.
- **Analyzers surface is the same as M5.** `src/commands/analyze.ts` registers eight subcommands (`component`, `blast-radius`, `layout`, `proxies`, `styles`, `wrappers`, `risk`, `graph`) — all emit `E_NOT_IMPLEMENTED_M2`; only `jet` is live (regex, M5).
- **M5 stretch tools are partially wired.** `src/commands/{watch,parity}.ts`, `src/analyzers/jet.ts`, `src/codemods/helpers/experimental-layout-skeleton.ts`, `src/report/help-json.ts` exist but do not consume the index.
- **Carry-forward carry-overs already documented** in `.okf/workflows/`: build-finding-id + css-cache-findings. Both are constraints here, not new work.
- **Tests**. `tests/unit/codemods/{manifest,scaffold,wrapper}.test.ts` exist; `tests/unit/rules/` is empty. New test work follows existing patterns (vitest + tmp dirs).

## 1. Goal

Build the **M2 analyzer / rule-visitor layer** so that:

1. Sixteen rule visitors run over Babel ASTs and write findings into the SQLite index.
2. Three M2 analyzers — entity dossiers, WX-WRAPPER L-classification, proxy endpoint tables — read findings/relations out of the index to produce richer output.
3. M4 codemods (scaffold, ids, proxy, template, wrapper) consume the analyzers via a single `CodemodContext` so their output is entity-classified, blast-radius-aware, and TODO-source-tagged.
4. M5 stretch tools (watch, parity, jet, layout-skeleton, JSON help) plug into the same query surface — no parallel infra.

This is a **focused unblock** of M4, not the full M2 milestone (file-risk rollup, graph exporters, brief, explain recipe loader, cookbook v1 deferred). It touches only the surface the brief identifies: rule visitors, the three M2 analyzers, codemod integration, M5 readiness.

## 2. Deliverables

### D1. Rule registry — `src/rules/registry.ts`
- Single export: `runVisitors(file, parseResult, source): Finding[]` with a `name → Visitor` map.
- Auto-discovers visitors in `src/rules/wx-*.ts`; explicit `register()` for tests.
- Each `Finding` shape mirrors `FindingRecord` (`src/index/types.ts`) and uses `buildFindingId(inputs, repoRelPath)`.

### D2. Rule visitors (17 total — the subset landed in this plan; same superset as `m2-analyzers-brief-explain.md` §2)
| Tranche | Rule IDs | Why now |
|---|---|---|
| A (M4-critical) | `WX-PROXY-DEF`, `WX-PROXY-URL`, `WX-AJAX`, `WX-WRAPPER`, `WX-LAYOUT`, `WX-EVENT`, `WX-EVENT-HANDLER`, `WX-TEMPLATE` | Codemod critical: proxy, wrapper-refuse gate, layout-codemod scaffolding, template helper. |
| B (helper) | `WX-ID-DEF`, `WX-ID-REF`, `WX-CSS-SELECTOR`, `WX-CSS-PROP`, `WX-SKIN` | Dossier support for wrapper L-classification, CSS hooks, layout-skin numeric resolution. |
| C (dossier) | `WX-UI-ROOT`, `WX-VIEW`, `WX-LOCALE`, `WX-HTML-HELPER`, `WX-MISC-GLOBAL` | Entity dossier completeness (consumed-API table). |
| D (proto) | `WX-PROTO`, `WX-PROTO-USE`, `WX-ID-REF-MEMBER` | `analyze component` proto chain. |

Deferred to M3/M4: `WX-DP`, `WX-SYNC`, `WX-BIND`, `WX-JET` (per the existing spec).

Each visitor: ≥3 unit tests in `tests/unit/rules/wx-*.test.ts`. Visitor inputs: `(parseResult: ParseSuccess, source: string, ctx: VisitorContext)` — `source` is an explicit parameter (not a field of `VisitorContext`) so visitors can produce verbatim source slices per spec §6.4. `runVisitors(ctx, parseResult, source)` mirrors this signature with `ctx` first. Outputs: `Finding[]`.

### D3. Three M2 analyzers

| File | Reads | Produces |
|---|---|---|
| `src/analyzers/dossiers.ts` | one entity + its files + findings + relations + wrapper linkage | `EntityDossier` (§8.1 shape) |
| `src/analyzers/wrappers.ts` | `WX-WRAPPER` finding + `WX-ID-REF` evidence + `WX-UI-ROOT` mount | `WrapperClassification { level: L0\|L1\|L2\|L3\|unknown, blastRadius: EntityId[], hazards: string[], externalContract: Contract }` |
| `src/analyzers/proxies.ts` | `WX-PROXY-DEF` + `WX-PROXY-URL` + `WX-AJAX` per entity | `ProxyEndpointTable { name, endpoints: Endpoint[] }` where each endpoint carries the original transform body **verbatim** (spec §6.4) |

### D4. Codemod integration surface — `src/codemods/context.ts`
- `class CodemodContext` constructed with `(db, repoRoot, verbose?)`.
- Methods: `getDossier(id)`, `getWrapperLevel(id)`, `getProxyTable(name)`, `getBlastRadius(id, depth?)`, `getEntitiesForFile(path)`, `getFindingsForFile(path)`, `getFindingsForRule(ruleId)`, `getFindings(where?)`.
- All codemods in `src/codemods/*.ts` gain an **optional first arg** `ctx`. When absent, behavior is unchanged — existing tests remain green.
- `src/commands/refactor.ts` instantiates `CodemodContext` once per invocation; threads it via `runCodemod(changes, { ctx, ... })`.

### D5. M5 readiness hooks
- `src/commands/sweep.ts` (new) — full pipeline: walk → cache-aware → parse → `runVisitors` → DB write. Required so M5 `watch` and M2 `analyze *` have a non-empty index to read.
- `src/commands/watch.ts` — incremental re-run of the sweep pipeline (M5 §1).
- `src/commands/parity.ts` — when an index is present, read `entities` table for `id:`/`label:`; fall back to current regex when absent.
- `src/analyzers/jet.ts` — keep current regex path (already shipped); add a wrapper that reads `entity_dossier` for `jet_view` rows when an index exists.
- `src/codemods/helpers/experimental-layout-skeleton.ts` — accept optional `ctx`; if provided, read `WX-LAYOUT` and emit concrete jsx children instead of the generic skeleton box.
- `src/report/help-json.ts` — include schemas for all newly wired commands.

## 3. Out of scope (explicit non-goals)

- Full M2 milestone items deferred to `m2-analyzers-brief-explain.md`: file-risk rollup, `risk/factors.ts`, graph exporters (`dot|mermaid`), `brief` 10 sections, `explain` recipe loader, cookbook v1 (16 markdown files), `risk` command, all eight `analyze *` subcommands beyond the three analyzers in D3.
- M3 ledger / `verify` family / SARIF — untouched.
- `WX-DP`, `WX-SYNC`, `WX-BIND`, `WX-JET` rules — untouched (per spec).
- Index migrations — none required. `0001-init.sql` already contains the columns this layer needs.
- Async streaming walker / worker pool integration — Phase 6 work (already-stubbed in `src/scanners/cache-aware.ts`). Visitors run synchronously for now.

## 4. Architecture

```text
                ┌──────────────────────────────┐
                │  src/commands/refactor.ts    │
                │  builds CodemodContext(db)   │
                └──────────────┬───────────────┘
                               │  (also watch/sweep/parity)
                ┌──────────────▼───────────────┐
                │  src/codemods/context.ts     │ NEW — single read surface
                │  getDossier, getWrapperLevel,│
                │  getProxyTable, getBlastRadius, …
                └──────────┬──────┬────────────┘
                           │      │
            ┌──────────────┘      └──────────────┐
            ▼                                    ▼
  ┌─────────────────────────┐         ┌──────────────────────────┐
  │ src/analyzers/dossiers  │         │ src/analyzers/wrappers   │
  │       .ts (NEW)         │         │       .ts (NEW)          │
  │ reads findings +        │         │ reads WX-WRAPPER,        │
  │   relations per entity  │         │   WX-ID-REF evidence     │
  └────────────┬────────────┘         └────────────┬─────────────┘
               │                                  │
               ▼                                  ▼
       ┌──────────────────────────────────────────────────┐
       │  src/index/store.ts (existing)                  │
       │  tables: files / entities / relations / findings│
       │  queries: getEntity, getFindingsForRule, …       │
       └──────────────────────────▲──────────────────────┘
                                  │ writes during sweep
                ┌─────────────────┴──────────────────────┐
                │  src/rules/wx-*.ts + registry.ts (NEW) │
                │  visitors over Babel AST (parser.ts)   │
                │  emit Finding[]                       │
                │  findingId via buildFindingId (§9.4)   │
                └───────────────────────────────────────┘
                                  ▲
                                  │ also read by
                ┌─────────────────┴──────────────────────┐
                │  src/commands/{watch,parity}.ts         │
                │  src/analyzers/jet.ts (extended)        │
                │  src/codemods/helpers/experimental-layout-skeleton.ts │
                │  src/report/help-json.ts                │
                └────────────────────────────────────────┘
```

**Boundary rule:** analyzers read from the index only (no AST). Rule visitors run over ASTs during sweep (write findings only). Codemods access the index via `CodemodContext`; they never open `better-sqlite3` directly.

## 5. Acceptance criteria

Operates from spec §17 + the orchestrator's brief. Each is testable.

1. `src/rules/registry.ts` exports `runVisitors(file, parseResult, source) → Finding[]`.
2. All 17 visitors in §D2 are present and individually unit-tested (≥3 tests each).
3. Every emitted Finding has `findingId` produced via `buildFindingId` (asserted in tests).
4. `src/analyzers/{dossiers,wrappers,proxies}.ts` are implemented and unit-tested with at least one positive + one negative fixture per analyzer.
5. `analyze.component <entity>` returns a non-empty dossier for any entity present in the corpus.
6. `analyze.wrappers` returns L-classification matching spec §6.2 (L0–L3).
7. `analyze.proxies` reproduces transform bodies **verbatim** when fixtures provide them.
8. `refactor.wrapper <entity> --level L2` (no `--force`) → `E_GATING`, exit 2; with `--force` → blast-radius summary printed inline before the codemod runs.
9. `refactor.proxy <name>` accepts `--endpoints` from `analyze.proxies --format json` (round-trip JSON shape match).
10. `refactor.scaffold` reads `ctx.getDossier(id)` and emits `<name>.MIGRATION.md` containing the dossier's events/proxy references as TODO markers.
11. Existing tests (`tests/unit/codemods/*`, `tests/integration/*`) do not regress.
12. `src/commands/sweep.ts` populates the index end-to-end on the corpus fixture.

## 6. Files & files-touched matrix

### Create
```
src/rules/registry.ts
src/rules/wx-proxy-def.ts
src/rules/wx-proxy-url.ts
src/rules/wx-ajax.ts
src/rules/wx-wrapper.ts
src/rules/wx-layout.ts
src/rules/wx-event.ts
src/rules/wx-event-handler.ts
src/rules/wx-template.ts
src/rules/wx-id-def.ts
src/rules/wx-id-ref.ts
src/rules/wx-css-selector.ts
src/rules/wx-css-prop.ts
src/rules/wx-skin.ts
src/rules/wx-ui-root.ts
src/rules/wx-view.ts
src/rules/wx-locale.ts
src/rules/wx-html-helper.ts
src/rules/wx-misc-global.ts
src/rules/wx-proto.ts
src/rules/wx-proto-use.ts
src/rules/wx-id-ref-member.ts
src/analyzers/dossiers.ts
src/analyzers/wrappers.ts
src/analyzers/proxies.ts
src/codemods/context.ts
src/commands/sweep.ts
tests/unit/rules/*.test.ts             # one per visitor (17 files)
tests/unit/analyzers/dossiers.test.ts
tests/unit/analyzers/wrappers.test.ts
tests/unit/analyzers/proxies.test.ts
tests/unit/rules/registry.test.ts
tests/unit/codemods/context.test.ts
tests/integration/sweep-end-to-end.test.ts
tests/integration/analyze-component-dossier.test.ts
tests/integration/analyze-wrappers-lclass.test.ts
tests/integration/analyze-proxies-verbatim.test.ts
tests/integration/codemods-context.test.ts
tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx
tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx
tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx
tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx
tests/fixtures/corpus/app/proxies/custom-proxy.js
```

### Modify
```
src/commands/analyze.ts        # wire component/wrappers/proxies to real impls
src/commands/refactor.ts       # build CodemodContext, thread ctx
src/commands/sweep.ts          # (NEW above; replace E_NOT_IMPLEMENTED_M1 in bin)
src/commands/watch.ts          # use new sweep pipeline
src/commands/parity.ts         # index-aware with regex fallback
src/analyzers/jet.ts           # index-aware wrapper around current regex
src/codemods/scaffold.ts       # accept optional ctx; read dossier for migration notes
src/codemods/proxy.ts          # accept optional ctx; codify Endpoint shape
src/codemods/wrapper.ts        # accept optional ctx; gate uses WrapperClassification
src/codemods/template.ts       # accept optional ctx
src/codemods/ids.ts            # accept optional ctx
src/codemods/run.ts            # RunOptions gains ctx (Phase 4)
src/codemods/helpers/experimental-layout-skeleton.ts # accept optional ctx
src/scanners/cache-aware.ts    # after parse, run visitors + write findings
src/report/help-json.ts        # add schemas for new commands
src/bin/dewebix.ts             # register sweep command
docs/dewebix-continuation/m4-codemods.md  # note M4-context integration
```

### Constraints (do not touch)
- `src/index/sql/0001-init.sql` — schema suffices. **No destructive change.**
- Existing codemod function signatures — back-compat via optional `ctx` first arg.
- `src/util/hashing.ts` — keep both `findingIdHash` and `buildFindingId`; visitors **must** call `buildFindingId` (per `.okf/workflows/phase5-build-finding-id.md`).
- `src/scanners/parser-options.ts` — decorators encoding frozen (per `.okf/pitfalls/decorators-plugin-encoding.md`).
- `src/codemods/gating.ts`, `manifest.ts` — unchanged.
- `src/codemods/{recast-print,manifest,gating}.ts` — unchanged.

## 7. Verification

```bash
# Unit
npm test -- --grep rules            # 17 visitors × ≥3 tests
npm test -- --grep analyzers        # dossiers, wrappers, proxies
npm test -- --grep codemods         # context wired into scaffold/proxy/wrapper

# Integration
npm test -- --grep sweep-end-to-end          # full pipeline populates index
npm test -- --grep analyze-component-dossier
npm test -- --grep analyze-wrappers-lclass
npm test -- --grep analyze-proxies-verbatim
npm test -- --grep codemods-context

# Full regression
npm test
```

Manual smoke (on corpus):
1. `dewebix sweep` populates findings for WX-WRAPPER, WX-PROXY-DEF, WX-LAYOUT, …
2. `dewebix analyze wrappers` prints L-classification per wrapper.
3. `dewebix refactor wrapper wrapper:L2 --level L2` → `E_GATING` exit 2; `--force` prints blast radius before running.
4. `dewebix analyze proxies --format json | jq '.endpoints'` round-trips into `dewebix refactor proxy foo --endpoints "$(…)"`.

## 8. Risks & unknowns

- **Risk:** Babel AST path normalization for stable finding IDs. *Mitigation:* `buildFindingId` already strips line numbers from AST paths (per `.okf/workflows/phase5-build-finding-id.md`); visitors pass `(rule, astPath, entityId)` consistently.
- **Risk:** WX-WRAPPER L-classification depends on combining `WX-WRAPPER` with `WX-ID-REF` and possibly `WX-UI-ROOT` evidence. Missed classifications → wrong gates. *Mitigation:* each level has an explicit heuristic in `analyzers/wrappers.ts`; `level: 'unknown'` returned when evidence is insufficient (codemod treats as refuse-required); corpus L0/L2 fixtures pin behavior.
- **Risk:** Proxy `transform`-body reproduction must be **verbatim** (spec §6.4). Babel AST for function expressions may not preserve whitespace. *Mitigation:* store the raw source substring (`file.substring(spanStart, spanEnd)`) in `findings.data_json`; `analyzers/proxies.ts` reads `data_json` and re-emits unchanged.
- **Risk:** Codemods gain an optional `ctx` first arg, but downstream consumers (e.g., `commands/refactor.ts`) must be careful with closures. *Mitigation:* keep ctx optional and avoid capturing it in non-codemod modules.
- **Risk:** `cache-aware.ts` change to run visitors adds a DB write step; this may interact poorly with the hash-cache write (per `.okf/workflows/phase5-css-cache-findings.md`). *Mitigation:* wrap the new DB writes in the same try/finally as the cache write; failed writes do not abort the sweep.

## 9. Open questions for orchestrator / overseer

1. **Risk module coupling.** Should the three analyzers in D3 live next to a minimal `src/risk/factors.ts`, or carry inline numeric risk tags? (Current plan: inline tags in `analyzers/wrappers.ts`; full file rollup is out of scope per §3.)
2. **analyze command wiring.** Replace the `E_NOT_IMPLEMENTED_M2` bodies in `src/commands/analyze.ts` for `component`/`wrappers`/`proxies` only, leaving the others as stubs until full M2 lands? (Current plan: yes — this is the minimum to make §D3 acceptance criteria testable end-to-end.)
3. **`src/commands/sweep.ts` scope.** Is a sync sweep command (used by tests and M5 `watch`) in scope here, or do we keep sweep as an internal helper used only from tests? (Current plan: a sync `sweep` command stub in `bin/dewebix.ts`; full async streaming is M6.)
4. **Visitor-data-json contract.** Schema for `findings.data_json` per visitor — define a TypeScript discriminated union in `src/index/types.ts`, or keep `Record<string, unknown>`? (Current plan: discriminate per rule ID via a small `findings.ts` module that lists `(ruleId) → json-schema-of-data`; new file in this scope.)

These questions do not block plan phases 1–3. They are resolved in phase 4 (codemod context wiring) and phase 5 (M5 readiness).
