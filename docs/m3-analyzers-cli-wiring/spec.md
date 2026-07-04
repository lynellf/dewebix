# Spec — M3 Analyzers + `analyze` CLI Command Wiring (Phase 2 of M4-Unblock)

## 0. What I Found

A focused investigation against the current repo state (after Phase 1 / M2 visitors landed):

**Already shipped (do NOT redo):**
- 16 M2 rule visitors live in `src/rules/wx-*.ts` (not in `stubs/`); each has a `tests/unit/rules/wx-*.test.ts` with ≥3 tests. The 4 stubs still in `src/rules/stubs/` are the deferred rules: `wx-dp.ts`, `wx-sync.ts`, `wx-bind.ts`, `wx-jet.ts` — these remain stubs.
- `src/rules/finding-schemas.ts` documents the `data_json` shape per rule ID (already aligned with what the visitors emit).
- `src/rules/registry.ts` registers 16 M2 visitors plus 7 M1 + 4 stubs (27 total).
- `src/codemods/context.ts` (CodemodContext) — full read surface; consumed by `scaffold.ts`, `wrapper.ts`, `proxy.ts`, etc.
- `src/commands/sweep.ts` — full sync pipeline (walk → parse → run visitors → DB write); idempotent.
- `src/analyzers/jet.ts` — index-aware template (regex fallback path); demonstrates the pattern.
- `src/index/{store,repo,types,sql/0001-init.sql}.ts` — schema covers what Phase 2 needs; no migration required.

**Missing (this phase's work):**
- `src/analyzers/wrappers.ts` — does not exist
- `src/analyzers/dossiers.ts` — does not exist
- `src/analyzers/proxies.ts` — does not exist
- `src/commands/analyze.ts` — `component`, `wrappers`, `proxies` subcommands still emit `E_NOT_IMPLEMENTED_M2`
- `tests/fixtures/corpus/app/{wrappers,proxies}/*.jsx` — fixtures don't exist
- 3 unit test files (`tests/unit/analyzers/{wrappers,dossiers,proxies}.test.ts`)
- 3 integration test files (`tests/integration/analyze-{wrappers-lclass,component-dossier,proxies-verbatim}.test.ts`)
- 1 round-trip integration test (`tests/integration/sweep-to-analyze-roundtrip.test.ts`)

**Established API to follow (NOT the stale phase-2 doc):**
- Visitor contract: `Rule.visitor(file: RuleFile, ctx: RuleContext): Finding[]` — see `src/rules/types.ts`, `src/rules/emit.ts`.
- Finding ID computation: `buildFindingId(inputs, repoRelPath)` from `src/util/hashing.ts` (per `.okf/workflows/phase5-build-finding-id.md`).
- DB access: via `IndexRepository` (`src/index/repo.ts`) for typed queries, or raw `better-sqlite3` prepared statements (matches `CodemodContext`'s style).
- Index-aware pattern (regex fallback): `src/analyzers/jet.ts` is the canonical example.

**Constraint reaffirmed:** `entity_id` in `findings` is currently `null` (sweep writes `null` for entity_id; Phase 6 entity-linking is deferred). Analyzers must work with this gap by either:
1. Resolving entity IDs via the `entities` table by name match (`kind=wrapper AND name=<data_json.componentName>`), OR
2. Querying findings by `file_id` and using `data_json` for disambiguation.

`CodemodContext.getWrapperLevel(...)` already does #1 via `getDossier(...)` → `getWrapperLevelById(...)`. The wrappers analyzer follows the same pattern.

**Out of scope (deferred to M3/M4/M6):**
- `blast-radius`, `layout`, `styles`, `graph`, `risk` analyze subcommands (remain `E_NOT_IMPLEMENTED_M2`).
- WX-DP / WX-SYNC / WX-BIND / WX-JET rule implementations (still stubs).
- Async streaming walker / worker pool integration (M6).
- SARIF reporter / ledger round-trip (M3).
- L3 (data-entangled) detection (requires WX-DP/SYNC/BIND; Phase 2 returns `'unknown'` for L3 candidates, matching the documented Phase 2 behavior).

**Baseline:** 544 tests pass (`npm test`); no regressions is the gate.

## 1. Goal

Land the three M2 analyzers (`wrappers`, `dossiers`, `proxies`) and wire the `analyze` CLI's `component`, `wrappers`, `proxies` subcommands to read from the SQLite index instead of returning `E_NOT_IMPLEMENTED_M2`. After this phase:

- `dewebix sweep` populates findings from the 16 M2 visitors (already wired).
- `dewebix analyze wrappers` returns L0–L3 classification per wrapper (with `'unknown'` for L3 until deferred rules ship).
- `dewebix analyze component <entity>` returns a non-empty dossier.
- `dewebix analyze proxies` returns an endpoint table with **verbatim** `transformBody` reproduction (spec §6.4).
- The other 5 analyze subcommands remain stubs (intentional per spec §3 of the senior plan).

## 2. Deliverables

### D1. `src/analyzers/wrappers.ts` — L0–L3 classifier

```ts
export type ClassifierLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'unknown';

export interface WrapperClassification {
  entityId: string;
  level: ClassifierLevel;
  blastRadius: string[];   // entity IDs that break if this changes
  hazards: string[];
  externalContract: { props: string[]; callbacks: string[] };
}

export function classifyOne(
  db: import('better-sqlite3').Database,
  entityId: number,
): WrapperClassification | null;

export function classifyAll(
  db: import('better-sqlite3').Database,
): WrapperClassification[];
```

**L-classification decision table (evidence-driven):**

| Level | Required evidence |
|---|---|
| `unknown` | No `WX-WRAPPER` finding for the entity. |
| `L0 sealed` | `WX-WRAPPER` present; no `WX-ID-REF` hits for `$$('<this.id>')` outside the wrapper's own file. |
| `L1 instance-leaky` | `WX-WRAPPER` present AND `useImperativeHandle` heuristic fired (`data_json.heuristics.includes('useImperativeHandle')`). |
| `L2 registry-leaky` | `WX-WRAPPER` present AND a `WX-ID-DEF` for an `id:` inside the wrapper's file AND a `WX-ID-REF` outside the wrapper's file. |
| `L3 data-entangled` | Requires `WX-DP` / `WX-SYNC` / `WX-BIND` findings (not yet shipped). Returns `'unknown'` for L3 candidates until those rules land. |

**Naming note:** exposes `ClassifierLevel` to avoid colliding with `WrapperLevel` from `src/codemods/wrapper.ts`. Both string unions are identical values; the codemod layer keeps its existing `WrapperLevel` export for back-compat. `CodemodContext.getWrapperLevel(...)` already returns `WrapperClassification` whose `level` is typed as the codemod's `WrapperLevel` (compatible string set).

**Entity resolution:** `classifyOne` accepts an integer `entityId`. To resolve a wrapper by name (e.g. from CLI input), callers should first call `IndexRepository.getEntitiesByKind('wrapper')` (or query directly), then iterate. The wrappers analyzer does NOT perform name resolution itself — that's the CLI layer's job.

**`blastRadius` computation:**
- Read all `WX-ID-DEF` findings in the wrapper's file to get the wrapper's claimed IDs.
- Read all `WX-ID-REF` findings **outside** the wrapper's file where `entityId` matches any of the wrapper's IDs.
- Return the entity names (or IDs) of those external referrers as the blast radius.
- For L1: include the wrapper's own file as the only "blast" if no external references exist; this signals the imperative-handle exposure surface.

### D2. `src/analyzers/dossiers.ts` — entity dossier builder

```ts
export interface EntityDossier {
  entityId: number;
  entityName: string;
  kind: import('../index/types.js').EntityKind;
  definingFile: { path: string; spanStart: number; spanEnd: number };
  identity: { viewType?: string; protoName?: string; wrapperName?: string };
  consumedApi: Array<{ fromRule: string; snippet: string; spanStart: number; spanEnd: number }>;
  events: Array<{ rule: string; name: string; spanStart: number; spanEnd: number }>;
  dataLinks: Array<{ proxyName: string; endpoints: string[] }>;
  styleHooks: { configContributed: string[]; cssSelectors: string[] };
  wrapper: { name: string; level: import('./wrappers.js').ClassifierLevel | null } | null;
  findings: Array<{ rule: string; findingId: string; risk: number; confidence: string }>;
  ledgerStatus: string | null;
}

export function buildDossier(
  db: import('better-sqlite3').Database,
  entityId: number,
): EntityDossier | null;
```

**Composition strategy:**
1. Resolve `entityId` → `entities` row → `file_id` → `files` row → path.
2. Query all findings where `file_id = ?` for the dossier's file.
3. Query relations where `src_entity = ?` OR `dst_entity = ?`.
4. If `WX-WRAPPER` finding present, call `classifyOne(db, entityId)` for wrapper linkage.
5. Assemble the dossier.

**Shape divergence:** `CodemodContext.getDossier(...)` (already landed) returns a simpler shape (`idDefs`, `idRefs`, `findings`, `referencedBy`). `buildDossier` returns the spec §8.1 shape. **Both coexist** — `buildDossier` is additive; codemods continue to consume the simpler `CodemodContext.getDossier(...)` shape. Document this divergence in the header comment of `dossiers.ts`.

**Backing rules consumed:**
- `WX-VIEW` (viewType) — `data_json.viewType`
- `WX-PROTO` / `WX-PROTO-USE` (protoName) — `data_json.name` / `data_json.protoName`
- `WX-EVENT` / `WX-EVENT-HANDLER` (events) — `data_json.eventName`
- `WX-PROXY-DEF` / `WX-PROXY-URL` (dataLinks) — `data_json.name`
- `WX-CSS-PROP` (configContributed) — `data_json.skinName`
- `WX-CSS-SELECTOR` (cssSelectors) — `data_json.selector`
- `WX-WRAPPER` (wrapper linkage) — `data_json.componentName`

### D3. `src/analyzers/proxies.ts` — endpoint table builder

```ts
export interface ProxyEndpoint {
  operation: 'load' | 'save' | 'result' | string;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Verbatim source slice for the transform body (spec §6.4 contract). */
  transformBody: string | null;
}

export interface ProxyEndpointTable {
  name: string;
  endpoints: ProxyEndpoint[];
  generatedAt: string;
}

export function buildEndpointTable(
  db: import('better-sqlite3').Database,
  proxyName: string,
): ProxyEndpointTable | null;

export function listEndpoints(
  db: import('better-sqlite3').Database,
): ProxyEndpointTable[];
```

**Verbatim body reproduction (spec §6.4):**
- `WX-PROXY-DEF` (already implemented) captures `source.slice(spanStart, spanEnd)` per `load`/`save`/`result` function into `findings.data_json.transformBody`.
- `buildEndpointTable` reads `findings.data_json`, deserializes, and re-emits unchanged. **No regex re-parsing.** Byte-exact reproduction is preserved as long as the visitor stores the slice at emit time and the analyzer reads it unmodified.

**URL resolution:**
- `WX-PROXY-URL` findings carry `data_json.url` and `data_json.context` (one of `'url' | 'save' | 'load' | 'ajax' | 'source'`).
- The endpoint table maps URL findings to operations by matching `context === operation` (`'load' → load`, `'save' → save`).
- For operations without explicit URLs (e.g., a `load` op without a matching `WX-PROXY-URL`), `url: ''`.

**HTTP method derivation:**
- Default `method: 'GET'` unless `data_json.context === 'save'` (then `'POST'`).
- `WX-AJAX` findings can refine method via `data_json.verb` (`get|post|put|del`); URL-verb mapping is `GET → get`, `POST → post`, etc.

### D4. `src/commands/analyze.ts` — wire 3 subcommands to real impls

Replace the `E_NOT_IMPLEMENTED_M2` bodies for `component`, `wrappers`, `proxies`. The other 5 subcommands (`blast-radius`, `layout`, `styles`, `graph`, `risk`) remain stubs (per senior spec §3).

**CLI shape (preserves existing `--format json|table` convention):**

```
dewebix analyze component <entity> [--format json|table]
dewebix analyze wrappers [--format json|table]
dewebix analyze proxies [--name <name>] [--format json|table]
```

**Error contract (exit codes):**
- `5` — `E_NO_INDEX` — `.dewebix/index.db` does not exist (user must run `dewebix sweep` first).
- `6` — `E_NOT_FOUND` — referenced entity/proxy does not exist in the index.
- `4` — `E_INTERNAL` — DB open failure / unexpected error (existing convention).
- `0` — success.

**Output format:**
- `json` (default when stdout is not a TTY): pretty-printed JSON to stdout.
- `table` (default on TTY): human-readable text rendering.
- Errors: `{ error: { code, message, hint } }` to stderr (matches existing convention).

**Index open:** use `openStore(dbPath)` from `src/index/store.js`; do NOT call `new Database(...)` directly. The CLI body:

```ts
const dbPath = join(cwd, '.dewebix', 'index.db');
if (!existsSync(dbPath)) { /* E_NO_INDEX */ }
const db = openStore(dbPath);
try {
  // ... call analyzer ...
} finally {
  db.close();
}
```

The other 5 subcommands remain unchanged.

### D5. Test fixtures (4 wrapper + 1 proxy)

```
tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx           # L0
tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx   # L1
tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx   # L2 (file A)
tests/fixtures/corpus/app/wrappers/orders-consumer.jsx          # L2 (file B — references $$('orders'))
tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx   # L3-target → 'unknown'
tests/fixtures/corpus/app/proxies/custom-proxy.js               # proxy with load + result + save
```

### D6. Test files

```
tests/unit/analyzers/wrappers.test.ts          # 3 positive + 3 negative
tests/unit/analyzers/dossiers.test.ts          # 2 positive + 2 negative
tests/unit/analyzers/proxies.test.ts           # 2 positive + 2 negative (incl. verbatim)
tests/integration/analyze-wrappers-lclass.test.ts        # sweep → analyze wrappers
tests/integration/analyze-component-dossier.test.ts      # sweep → analyze component
tests/integration/analyze-proxies-verbatim.test.ts       # sweep → analyze proxies (verbatim check)
tests/integration/sweep-to-analyze-roundtrip.test.ts     # sweep → analyze → refactor gate
```

### D7. Integration test: `sweep-to-analyze-roundtrip`

End-to-end on the corpus fixture:
1. Seed tmp repo with L2 wrapper + `$$('orders')` consumer.
2. `runSweep({ cwd })` → expect `WX-WRAPPER`, `WX-ID-DEF`, `WX-ID-REF` findings in DB.
3. `analyze wrappers` (CLI body call, not subprocess) → expect L2 with non-empty blastRadius.
4. `analyze proxies` → expect endpoint derivation.
5. Refactor L2 without `--force` → expect refusal (`E_GATING`, exit 2 — already covered by existing `codemods-context.test.ts`).

This test pins the full M4-unblock pipeline and exercises the boundary between Phase 1 (visitors) and Phase 2 (analyzers).

## 3. Out of scope (explicit non-goals)

- `blast-radius`, `layout`, `styles`, `graph`, `risk` analyze subcommands (deferred to later M2 milestone work).
- WX-DP / WX-SYNC / WX-BIND / WX-JET rule implementations (still stubs).
- Async streaming walker / worker pool integration (M6).
- SARIF reporter / ledger round-trip (M3).
- Brief / explain recipe loader / cookbook v1 (M2 deferred).
- Index migrations — `0001-init.sql` already covers all columns this phase needs.
- L3 (data-entangled) detection — returns `'unknown'` until WX-DP/SYNC/BIND ship.
- Changes to `CodemodContext` API surface — `dossiers.ts` adds `buildDossier` as a sibling, not a replacement.

## 4. Architecture

```text
┌──────────────────────────────────────────────────────────────┐
│  src/commands/analyze.ts                                     │
│    buildAnalyzeCommand                                       │
│      ├─ component   ──▶ buildDossier(db, entityId)           │
│      ├─ wrappers    ──▶ classifyAll(db) | classifyOne(db,id) │
│      ├─ proxies     ──▶ listEndpoints(db) | buildEndpoint   │
│      └─ [5 stubs]   ──▶ E_NOT_IMPLEMENTED_M2 (unchanged)     │
└────────────────────────┬─────────────────────────────────────┘
                         │  reads from index
┌────────────────────────▼─────────────────────────────────────┐
│  src/analyzers/{wrappers,dossiers,proxies}.ts (NEW)          │
│    classifies / composes from findings + entities + files   │
└────────────────────────┬─────────────────────────────────────┘
                         │
┌────────────────────────▼─────────────────────────────────────┐
│  src/index/store.ts + repo.ts (existing, no changes)         │
│    tables: files / entities / relations / findings           │
└────────────────────────▲─────────────────────────────────────┘
                         │  writes during sweep
┌────────────────────────┴─────────────────────────────────────┐
│  src/rules/wx-*.ts + registry.ts (EXISTING — Phase 1 done)   │
│    16 M2 visitors emit Finding[] with buildFindingId         │
└──────────────────────────────────────────────────────────────┘
```

**Boundary rule:** analyzers read from the index only (no AST). Rule visitors run over ASTs during sweep (write findings only). CLI body is a thin shell that opens the DB, calls the analyzer, and renders output. Codemods continue to use `CodemodContext` (their existing read surface); analyzers are NOT consumed by codemods directly — Phase 4 already wired codemods to `CodemodContext`.

## 5. Acceptance criteria

Each is testable.

1. `src/analyzers/{wrappers,dossiers,proxies}.ts` exist and each exports at least the functions specified in D1–D3.
2. `classifyOne` returns `'L0'` for `sealed-wrapper.jsx` fixture.
3. `classifyOne` returns `'L1'` for `instance-leaky-wrapper.jsx`.
4. `classifyOne` returns `'L2'` for `registry-leaky-wrapper.jsx` + sibling `$$('orders')` reference, with non-empty `blastRadius`.
5. `classifyOne` returns `'unknown'` for `data-entangled-wrapper.jsx` (no WX-DP/SYNC/BIND evidence).
6. `buildDossier` returns the §8.1 shape; returns `null` for an unknown entity.
7. `buildEndpointTable('cachedRest')` returns endpoints where `transformBody` byte-exactly equals the original source slice from the fixture.
8. `dewebix analyze wrappers` no longer returns `E_NOT_IMPLEMENTED_M2`.
9. `dewebix analyze component <entity>` returns a non-empty dossier against the corpus fixture.
10. `dewebix analyze proxies` returns endpoints with verbatim `transformBody` reproduction.
11. `dewebix analyze proxies --format json | jq '.endpoints'` produces valid JSON (round-trip test).
12. `dewebix analyze wrappers` with no index prints `E_NO_INDEX` and exits 5.
13. `dewebix analyze component <nonexistent>` prints `E_NOT_FOUND` and exits 6.
14. `dewebix analyze blast-radius X` (and the other 4 stubs) still emit `E_NOT_IMPLEMENTED_M2` (regression check).
15. Existing 544 tests remain green (no regressions).
16. The new unit + integration tests bring the total to ≥ ~563 tests passing.

## 6. Files & files-touched matrix

### Create

```
src/analyzers/wrappers.ts                          # NEW
src/analyzers/dossiers.ts                          # NEW
src/analyzers/proxies.ts                           # NEW
tests/unit/analyzers/wrappers.test.ts              # NEW
tests/unit/analyzers/dossiers.test.ts              # NEW
tests/unit/analyzers/proxies.test.ts               # NEW
tests/integration/analyze-wrappers-lclass.test.ts  # NEW
tests/integration/analyze-component-dossier.test.ts # NEW
tests/integration/analyze-proxies-verbatim.test.ts  # NEW
tests/integration/sweep-to-analyze-roundtrip.test.ts # NEW
tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx
tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx
tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx
tests/fixtures/corpus/app/wrappers/orders-consumer.jsx
tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx
tests/fixtures/corpus/app/proxies/custom-proxy.js
```

### Modify

```
src/commands/analyze.ts        # wire component/wrappers/proxies bodies
```

### Constraints (do not touch)

- `src/index/sql/0001-init.sql` — schema suffices.
- `src/util/hashing.ts` — keep both `findingIdHash` and `buildFindingId`; analyzers read findings by `finding_id`.
- `src/scanners/parser-options.ts` — decorators encoding frozen.
- `src/codemods/context.ts` — already-landed API; do not change.
- `src/codemods/{wrapper,proxy,scaffold,template,ids}.ts` — already accept `ctx`; do not change.
- `src/commands/refactor.ts` — already builds `CodemodContext`; do not change.
- `src/commands/sweep.ts` — already runs visitors; do not change.
- `src/rules/wx-*.ts` — Phase 1 already shipped; do not change.
- Existing M1 analyze subcommands (`analyze jet`) — do not touch.

## 7. Verification

```bash
# Per-analyzer unit tests:
npm test -- --grep analyzers/wrappers
npm test -- --grep analyzers/dossiers
npm test -- --grep analyzers/proxies

# Integration (sweep → analyze):
npm test -- --grep analyze-wrappers-lclass
npm test -- --grep analyze-component-dossier
npm test -- --grep analyze-proxies-verbatim
npm test -- --grep sweep-to-analyze-roundtrip

# Full regression:
npm test
```

Manual smoke (on corpus):

```bash
dewebix init
dewebix sweep
dewebix analyze wrappers              # should print L-classification table
dewebix analyze wrappers --format json
dewebix analyze component view:orders
dewebix analyze proxies --format json | jq '.endpoints'
dewebix analyze wrappers | head       # sanity check no E_NO_INDEX
```

## 8. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `entity_id` is null in `findings` (Phase 6 entity-linking gap) | High — wrappers analyzer can't link findings to entities by FK | Use `data_json.componentName` + `entities.kind='wrapper' AND name=...` lookup (mirrors `CodemodContext.getWrapperLevel`). Document the dependency in the analyzer's header comment. |
| Verbatim `transformBody` may include whitespace or comments not preserved by Babel AST traversal | Medium — spec §6.4 contract requires byte-exact | `WX-PROXY-DEF` already uses `source.slice(start, end)` which preserves bytes exactly. The unit test in `tests/unit/analyzers/proxies.test.ts` asserts byte-equality against a fixture. |
| L3 fixtures can't actually be classified as L3 (rules absent) | Low — documented behavior | Phase 2 returns `'unknown'` for `data-entangled-wrapper.jsx` fixture; comment in the test makes the deferred-rule dependency explicit. |
| CLI bodies in `analyze.ts` need to handle `db.close()` on every error path | Low — leaks SQLite handle | Use `try { ... } finally { db.close(); }` pattern in each subcommand body. |
| Phase 6 entity-linking may eventually overwrite `null` with real IDs; analyzers must not break | Low — additive | Analyzers that fall back to name lookup also work when `entity_id` is populated; both paths converge on the same `entityId` row. |
| Test isolation: integration tests share `.dewebix/index.db` paths | Low — flakiness | Use `mkdtempSync(...)` per test (matches `tests/integration/sweep-end-to-end.test.ts` pattern). |

## 9. Open questions

1. **`dossiers.ts` shape divergence from `CodemodContext.getDossier`.** Should `buildDossier` supersede the simpler `getDossier` shape, or coexist? **Current plan: coexist.** Both return different shapes; codemods keep using `getDossier`. **Recommend:** add a deprecation note in a future cleanup phase, not in this one.

2. **Wrapper L1 heuristic specificity.** The `data_json.heuristics.includes('useImperativeHandle')` check is exact. Is there a risk that a wrapper calls `useImperativeHandle` without leaking an instance? **Current plan:** yes, accept this as the L1 signal — it's a conservative bias (more L1s than strictly needed) but matches the spec's intent (imperative-handle is an instance-leak surface).

3. **`analyze proxies` default behavior.** Should `dewebix analyze proxies` (no `--name`) list all proxies, or print a summary? **Current plan:** list all (table or JSON depending on `--format`). The `ProxyEndpointTable[]` return type from `listEndpoints(db)` supports both.

These questions do not block implementation. If reviewer feedback lands before plan approval, address in a follow-up commit.