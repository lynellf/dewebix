# Spec — M2 Analyzer Suite Completion (Phase 3 of M4-Unblock)

## 0. What I Found

A focused investigation against the current repo state (after Phase 2 / M3 analyzers wired):

**Already shipped (do NOT redo):**
- 16 M2 rule visitors live in `src/rules/wx-*.ts` (not in `stubs/`), each with ≥3 tests in `tests/unit/rules/`. 4 stubs remain: `wx-dp.ts`, `wx-sync.ts`, `wx-bind.ts`, `wx-jet.ts` — explicitly deferred to M3/M4 per spec §3.
- `src/rules/finding-schemas.ts` documents the `data_json` shape per rule ID; used by all existing analyzers.
- `src/rules/registry.ts` registers 16 M2 visitors + 7 M1 + 4 stubs (27 total).
- `src/analyzers/{wrappers,dossiers,proxies}.ts` — three M2 analyzers live (Phase 2a, 2b); each is a plain function over `Database.Database`.
- `src/analyzers/jet.ts` — index-aware regex-fallback analyzer (Phase 5).
- `src/commands/analyze.ts` — wired for `analyze component`, `analyze wrappers`, `analyze proxies` (Phase 2c). The other five subcommands (`blast-radius`, `layout`, `styles`, `graph`, `risk`) still emit `E_NOT_IMPLEMENTED_M2`.
- `src/codemods/context.ts` — `CodemodContext` carries `getBlastRadius` (reads `relations WHERE kind='references'`) and other query methods.
- `src/index/{store,repo,types,sql/0001-init.sql}` — SQLite substrate; no migration required for this phase (`0001-init.sql` covers all columns needed).
- Baseline: **577 tests green** (`npm test`).

**Established API to follow (NOT spec-only/doc-only):**
- Visitor contract: `Rule.visitor(file: RuleFile, ctx: RuleContext): Finding[]` (see `src/rules/types.ts`, `src/rules/emit.ts`).
- Finding ID: `buildFindingId(inputs, repoRelPath)` from `src/util/hashing.ts` — analyzers read `findings.finding_id` as-is.
- DB access: raw `better-sqlite3` prepared statements inside analyzer functions (mirrors `CodemodContext` query style; matches Phase 2a-c convention).
- CLI body: `try/finally { db.close(); }`; `openStore(dbPath)`; exit codes `5` (E_NO_INDEX), `6` (E_NOT_FOUND), `4` (E_INTERNAL).
- Analyzer module layout: top-of-file named exports (`buildBlastRadius`, `buildLayoutModel`, …); types stay close to consumers.
- Test framework: vitest + in-memory SQLite + byte-equivalent schema mirror (matches `tests/unit/analyzers/wrappers.test.ts`).

**Constraint reaffirmed:**
- `findings.entity_id` is NULL in production (Phase 6 entity-linking deferred). All five new analyzers resolve entity → file via `entities` table by id match, the same way `classifyOne` does.
- `relations` table is sparsely populated (visitors emit findings, not relations). The blast-radius analyzer will work from findings directly — same pattern as `wrappers.ts` — and document this fallback in its header.
- `WX-ID-DEF.data_json` carries only `{ webixContext, viewType }` — the id literal itself must be recovered from the file source via the regex pattern in `wrappers.ts` (`ID_DEF_PATTERN`).
- `WX-ID-REF` snippets (e.g. `` $$('orders') ``) carry the id literal in the snippet, recoverable via `extractIdFromSnippet` in `wrappers.ts`.
- L3 (data-entangled) detection still returns `'unknown'` because WX-DP/SYNC/BIND rules remain stubs.
- `BABEL_PARSER_OPTIONS` is frozen (per `.okf/pitfalls/decorators-plugin-encoding.md`); analyzers must NOT re-parse source — they read findings only.
- No new third-party dependencies beyond spec §16 (`recast`, `postcss`, `enhanced-resolve`, `parse5` already declared; not needed for this phase).

**Out of scope (deferred to other phases):**
- WX-DP / WX-SYNC / WX-BIND / WX-JET rule implementations (still stubs).
- Async streaming walker / worker pool integration (M6).
- SARIF reporter / ledger / `verify` family / `plan` / `brief` / `explain` recipe loader / cookbook v1 (M2 remaining + M3).
- `refactor scaffold <entity>` integration with new analyzers (M4 codemods; this phase reads only, never writes).
- Migrations to `0001-init.sql` — schema suffices for all five analyzers.

## 1. Goal

Land the remaining five M2 analyzers — `blast-radius`, `layout`, `styles`, `graph`, `risk` — and wire their CLI subcommands so `dewebix analyze {blast-radius,layout,styles,graph,risk}` no longer returns `E_NOT_IMPLEMENTED_M2`. After this phase:

- `dewebix sweep` populates findings from the 16 M2 visitors (already wired).
- `dewebix analyze blast-radius <entity> [--depth N] [--csv <path>]` returns the spec §8.2 CSV (or its JSON envelope equivalent for `--format json`).
- `dewebix analyze layout <entity|file>` returns a normalized layout tree (§6.3) with skin constants resolved to numeric pixels where the active skin is known.
- `dewebix analyze styles [--for <entity>]` returns the §6.5 style-coupling report.
- `dewebix analyze graph [--around <entity>] [--format dot|mermaid|json]` returns a typed dependency graph in the requested format.
- `dewebix analyze risk [--file <path>] [--fail-on <0..5>]` returns the §10.1 factor table for an entity, or the §10.2 file-rollup for a path; with `--fail-on` it exits non-zero when the score threshold is met (gate-style).
- Each new analyzer has ≥3 unit tests + ≥1 integration test (sweep → analyze round-trip) on the corpus fixture.
- The 8 analyze subcommands are fully unstubbed.

## 2. Deliverables

### D1. `src/analyzers/blast-radius.ts` — transitive impact set

```ts
export interface BlastRadiusRow {
  targetId: string;
  targetType: string;
  impactedId: string;
  impactedType: string;
  relationPath: string;     // '->'-joined edge kinds (e.g. 'wraps->leaks(registry)->references')
  file: string;
  startLine: number;        // 0-based for now (line-independent after we add span->line map)
  endLine: number;
  risk: 0 | 1 | 2 | 3 | 4 | 5;  // §10.1
  riskFactors: string[];    // 'leaky-wrapper;sync-chain' style
  suggestedWave: number | null;
  notes: string;
}

export interface BlastRadiusResult {
  targetId: string;
  impactedCount: number;
  maxRisk: 0 | 1 | 2 | 3 | 4 | 5;
  byType: Record<string, number>;
  rows: BlastRadiusRow[];
  warnings: Array<{ code: string; message: string }>;
}

export function buildBlastRadius(
  db: import('better-sqlite3').Database,
  target: { kind: 'entity'; entityId: number } | { kind: 'file'; fileId: number } | { kind: 'string-id'; id: string },
  opts?: { depth?: number; plannedWave?: (filePath: string) => number | null },
): BlastRadiusResult | null;
```

**Behavior:**
1. Resolve target → starting set of findings (WX-ID-REF if the target claims an id; WX-WRAPPER-classified findings if a wrapper entity; WX-*-all rules if a file).
2. For each starting finding, walk the **findings graph** (NOT the underpopulated `relations` table) keyed by `WX-ID-DEF` (id declarations) → `WX-ID-REF` (id references). Match by id literal recovered from source (`ID_DEF_PATTERN`) or snippet (`extractIdFromSnippet`).
3. Track `relationPath` as a token list per row (each hop appends a token like `references`, `defines(id:foo)`, `wraps`, `leaks(L2)`).
4. Risk per row = max over the row's reachable findings' risk + small additive for each unique risk factor token encountered along the path (capped at 5; uses `src/risk/factors.ts` once D4 lands).
5. Suggested wave = caller-supplied function or `null` (M2 does NOT implement the wave planner; `plan` is M3 scope).
6. Output rows sorted by `risk` desc, then `impactedId` asc (deterministic).

**CSV columns (verbatim §8.2 header):**
```
target_id,target_type,impacted_id,impacted_type,relation_path,file,start_line,end_line,risk,risk_factors,suggested_wave,notes
```

`buildBlastRadius(...)` returns `BlastRadiusResult`; the CLI layer converts that to CSV via `--csv <path>` or `--format csv` (md/table rendering deferred to M3 reporters; Phase-3 CLI only emits JSON + CSV).

### D2. `src/analyzers/layout.ts` — normalized layout tree

```ts
export interface LayoutNode {
  kind: 'rows' | 'cols' | 'view' | 'resizer' | 'template' | 'multiview' | 'tabview' | 'accordion' | 'spacer';
  childCount: number;
  spans: { start: number; end: number };
  /** Resolved numeric pixels where the active skin is known. Null otherwise. */
  numeric?: {
    inputHeight?: number;     // from active skin (default 'material' = 34 per Webix public constants)
    padding?: { x: number; y: number };
    margin?: { x: number; y: number };
  };
  /** Flex/grid suggestion per §6.3 mapping table. */
  suggestion: string;
  /** Hazards (§6.3 second bullet). */
  hazards: Array<'resizer' | 'measured-size' | 'adjust' | 'autoheight'>;
  /** Original WX-* rule + snippet the node came from. */
  sourceRule: string;
  sourceSnippet: string;
}

export interface LayoutModel {
  file: string;
  entity: string | null;        // entity id or null when the model comes from a bare file
  skin: 'material' | 'mini' | 'flat' | 'compact' | 'contrast' | 'willow' | 'dark' | 'air' | 'web' | null;
  numericResolution: 'native' | 'fallback-defaults';
  nodes: LayoutNode[];
  computed: {
    treeDepth: number;
    viewNodeCount: number;
    viewTypesPresent: string[];
  };
  warnings: Array<{ code: string; message: string }>;
}

export function buildLayoutModel(
  db: import('better-sqlite3').Database,
  target: { kind: 'entity'; entityId: number } | { kind: 'file'; filePath: string },
): LayoutModel | null;
```

**Behavior:**
1. Pull all `WX-LAYOUT` findings in the target's file.
2. Resolve the active skin from `WX-SKIN` findings (most recent `webix.skin.set(...)` wins; default to `'material'` if absent and emit a warning).
3. For each layout container, derive `kind`, `childCount`, and a single-line `suggestion` (e.g. `flex row with gravity === flex-grow`).
4. Resolve `numeric` from a small in-repo skin-constants table (`src/analyzers/skin-constants.ts`):
   - `material`: inputHeight=34, paddingY=8, paddingX=10
   - `compact`: inputHeight=24, paddingY=4, paddingX=8
   - `web`: inputHeight=28, paddingY=6, paddingX=8
   - `air`: inputHeight=42, paddingY=12, paddingX=14
   - `mini`: inputHeight=22, paddingY=2, paddingX=6
   - `flat`/`contrast`/`willow`/`dark`: fallback to `material` numeric values (with a warning).
   The numbers are deliberately conservative placeholders cross-referenced from public Webix `skins.js` exports; documented in module header.
5. Compute per-model aggregates (`treeDepth`, `viewNodeCount`, distinct `viewTypesPresent`).
6. Hazards: any layout keyword `resizer` → `hazard:'resizer'`; `autoheight`/`autowidth` → `measured-size`; `adjust` → `adjust`. (Detected by string-scanning surrounding WX-VIEW snippet.)

### D3. `src/analyzers/styles.ts` — style-coupling report

```ts
export interface StyleReportRow {
  selector: string;
  targets: string[];          // detected view types the selector plausibly targets
  files: string[];
  specificity: number;        // numeric specificity
  findingIds: string[];
}

export interface StyleReportEntityRow {
  file: string;
  viewType: string;
  configClasses: string[];    // from WX-CSS-PROP
  cssSelectors: string[];     // WX-CSS-SELECTOR that include this viewType in `targets`
}

export interface StylesReport {
  scope: 'all' | { entity: string };
  globalSelectors: StyleReportRow[];       // WX-CSS-SELECTOR findings with empty `--for` filter
  entityRows: StyleReportEntityRow[];      // present only when --for was supplied
  warnings: Array<{ code: string; message: string }>;
}

export function buildStylesReport(
  db: import('better-sqlite3').Database,
  opts?: { forEntity?: { kind: 'entity'; entityId: number } | { kind: 'string-id'; id: string } },
): StylesReport;
```

**Behavior:**
1. Pull all `WX-CSS-SELECTOR` findings; each row reads `data_json.selector` and (when available) `data_json.targets` populated from the heuristic in §6.5 cross-reference.
2. Compute specificity from the selector pattern (count `#id`, `.class`, `[attr]`, element tokens — simple Webix-specific subset that ignores pseudo-classes beyond `:hover`).
3. Optional `--for <entity>`: also pull all `WX-CSS-PROP` and `WX-VIEW` findings in the entity's file; build a per-file row mapping the entity to the global selectors whose `targets` include this viewType.
4. Both shapes feed §6.5's "exactly which app CSS will silently stop applying" use case.

**Cross-reference helper (selector → view types):** small lookup table mirroring §6.1's WX-CSS-SELECTOR heuristic:
```ts
const SELECTOR_TO_VIEWS: Record<string, string[]> = {
  webix_hcell: ['datatable', 'treetable'],
  webix_cell: ['datatable', 'treetable', 'tree'],
  webix_list_item: ['list', 'dataview', 'grouplist'],
  webix_tree_branch: ['tree'],
  webix_tree_leaf: ['tree'],
  webix_button: ['button', 'icon', 'segmented'],
  webix_input: ['text', 'textarea', 'search'],
  webix_form: ['form'],
  webix_window: ['window'],
  webix_modal: ['window', 'popup'],
  webix_tab: ['tabview', 'tabbar'],
  webix_toolbar: ['toolbar'],
  webix_pager: ['pager'],
  webix_layout: ['rows', 'cols', 'cells'],
  webix_view: ['*'],
};
```
Documented in module header.

### D4. `src/risk/{factors.ts,file-rollup.ts}` + `src/analyzers/risk.ts`

```ts
// src/risk/factors.ts
export type RiskFactorToken =
  | 'proto-lifecycle'
  | 'leaky-wrapper'
  | 'registry-fanout'
  | 'sync-chain'
  | 'custom-proxy-transform'
  | 'css-internal'
  | 'layout-hazard'
  | 'dynamic-id'
  | 'template-embedded-handlers';

export interface FactorContext {
  hasProtoLifecycleOverride: boolean;   // WX-PROTO with $setSize/$getSize/render override
  wrapperLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'unknown' | null;
  externalRefFileCount: number;          // unique files containing WX-ID-REF for entity's id(s)
  syncChainCrossModuleEdges: number;    // WX-DP/SYNC/BIND edges (currently 0; deferred)
  hasCustomProxyTransform: boolean;      // WX-PROXY-DEF with result transform
  hasCssInternalSelector: boolean;       // WX-CSS-SELECTOR targeting an entity's viewType
  hasLayoutHazard: boolean;              // WX-LAYOUT with resizer/measured-size/adjust
  hasDynamicIdRef: boolean;              // WX-ID-REF with `data.dynamic === true`
  hasTemplateEmbeddedHandler: boolean;   // WX-TEMPLATE with onclick-style snippet
}

export function computeRisk(ctx: FactorContext): 0 | 1 | 2 | 3 | 4 | 5;

// src/risk/file-rollup.ts
export interface FileRollup {
  filePath: string;
  totalFindings: number;
  fileRiskScore: number;     // 0..100
  fileRiskLevel: 'low' | 'medium' | 'high' | 'critical';
  signalCounts: {
    protoUiCount: number;
    webixUiCount: number;
    wrapperCount: number;
    layoutDepth: number;
    dataProxyCount: number;
    styleHookCount: number;
    eventCount: number;
  };
  recommendedStrategy: 'strangler' | 'scaffold' | 'replace' | 'inline' | null;
}

export function rollupFileRisk(filePath: string, ctx: FileRollupContext): FileRollup;
```

**Behavior:**
1. `factors.ts` implements the §10.1 additive table; `computeRisk` clamps to 0..5 and returns the integer.
2. `file-rollup.ts` implements the §10.2 additive scorer and the 4-band function with explicit boundary tests at 0/21/46/71.
3. The CLI subcommand `--file <path>` triggers `rollupFileRisk(...)` and prints the row including `recommendedStrategy`. The strategy heuristic mirrors §17 plan recommendations (no wrapper + low-risk leaf → `replace`; wrapper-present → `scaffold`; proto-UI present → `inline`; L2/L3 wrapper → `strangler`).
4. `--fail-on <n>` makes the subcommand exit non-zero when `fileRiskScore >= n` (or `entityRisk >= n` in entity mode). Default: `0` (success), making `--fail-on` opt-in gate behavior.

### D5. `src/analyzers/graph.ts` + `src/analyzers/exporters/{json,dot,mermaid}.ts`

```ts
// src/analyzers/graph.ts
export interface GraphNode {
  id: string;
  label: string;
  kind: string;       // 'view' | 'wrapper' | 'proxy' | 'style_rule' | 'event_handler' | ...
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: 'references' | 'defines' | 'contains' | 'wraps' | 'leaks' | 'styles' | 'syncs_with' | 'binds' | 'saves_to' | 'loads_from';
  weight: number;     // risk weight for the edge
}

export interface TypedGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  generatedAt: string;
}

export function buildGraph(
  db: import('better-sqlite3').Database,
  opts?: { around?: string; depth?: number },
): TypedGraph;
```

**Behavior:**
1. Pull all `entities` rows (every node is an entity).
2. Pull all `relations` rows (inter-entity edges).
3. Additionally synthesize `references` edges from `WX-ID-DEF` (id claim) → `WX-ID-REF` (id reference) by matching id literals, mirroring the blast-radius algorithm.
4. `--around <entity>` keeps the BFS-limited subgraph; default is the full graph.
5. Three exporters live in `src/analyzers/exporters/{json,dot,mermaid}.ts`:
   - `json.ts`: identity export (round-trippable; used as the canonical form).
   - `dot.ts`: emits Graphviz DOT with `rankdir=LR`, deterministic node ordering.
   - `mermaid.ts`: emits Mermaid `flowchart LR` with quoted labels.
6. The CLI subcommand `--format dot|mermaid|json` selects one; default is `json`.

**Determinism:** nodes sorted by `id`; edges sorted by `(from, kind, to)`.

### D6. CLI wiring (`src/commands/analyze.ts`)

Replace `E_NOT_IMPLEMENTED_M2` bodies for `blast-radius`, `layout`, `styles`, `graph`, `risk`. Each follows the established shape (try/finally, `openStore`, exit codes 5/6/4/0).

```text
dewebix analyze blast-radius <entity> [--depth N] [--csv <path>] [--format json|table]
dewebix analyze layout <entity|file> [--format json|table]
dewebix analyze styles [--for <entity>] [--format json|table]
dewebix analyze graph [--around <entity>] [--format dot|mermaid|json] [depth N]
dewebix analyze risk [--file <path>] [--fail-on <0..5>] [--format json|table]
```

`entity` resolution helpers: parse `id:<name>`, `view:<name>`, `proto:<name>`, `proxy:<name>`, `wrapper:<path>#<name>`, `file:<path>`, or a bare path/integer entity ID. The 5 newly wired subcommands accept the same forms as the existing `analyze component <entity>` once we centralize the resolver. To avoid scope creep, each new subcommand accepts a more limited set (documented inline).

### D7. Test fixtures

```
tests/fixtures/corpus/app/layout/with-skin-constants.jsx        # WX-LAYOUT + WX-SKIN (material)
tests/fixtures/corpus/app/layout/resizer-layout.jsx            # WX-LAYOUT with resizer hazard
tests/fixtures/corpus/styles/webix-targeting.css               # WX-CSS-SELECTOR sample selectors
tests/fixtures/corpus/app/styles/style-coupling.jsx            # WX-CSS-PROP + WX-VIEW sample
```

The existing `wrappers/{registry-leaky-wrapper.jsx,orders-consumer.jsx}` pair also serves blast-radius end-to-end (it is already a fixture for the L2 blast radius classification).

### D8. Test files

```
tests/unit/analyzers/blast-radius.test.ts        # 3 positive + 2 negative (depth cap, dynamic-id warning)
tests/unit/analyzers/layout.test.ts             # 3 positive (skin numeric, resizer hazard, fallback numeric)
tests/unit/analyzers/styles.test.ts             # 3 positive + 2 negative (specificity, --for scoping)
tests/unit/analyzers/risk.test.ts               # 4 positive (factor boundary tests; 0/1/3/4 mapped)
tests/unit/risk/factors.test.ts                 # 9 tests (one per factor token)
tests/unit/risk/file-rollup.test.ts             # 4 tests (boundary: 0/21/46/71)
tests/unit/analyzers/graph.test.ts              # 2 positive + 1 round-trip (json idempotent)
tests/unit/analyzers/exporters/dot.test.ts      # deterministic header + sorted nodes
tests/unit/analyzers/exporters/mermaid.test.ts  # quoted labels
tests/integration/analyze-blast-radius-l2.test.ts           # sweep → blast-radius on L2 fixture
tests/integration/analyze-layout-skin-numeric.test.ts       # sweep → layout on with-skin-constants fixture
tests/integration/analyze-styles-coupling.test.ts           # sweep → styles
tests/integration/analyze-graph-roundtrip.test.ts           # json round-trip
tests/integration/analyze-risk-fail-on.test.ts              # --fail-on gate exit
```

## 3. Out of scope (explicit non-goals)

- WX-DP / WX-SYNC / WX-BIND / WX-JET rule implementations (still stubs; risk.sync-chain factor remains 0).
- L3 (data-entangled) detection — `'unknown'`; risk factor `sync-chain` therefore stays 0 in fixtures.
- Index migrations — `0001-init.sql` covers all columns needed.
- Async streaming walker / worker pool integration (M6).
- SARIF reporter / ledger round-trip / `plan` / `brief` / `explain` (other M2/M3 work).
- New third-party dependencies (no new npm packages).
- Refactor codemod integration beyond what M3-wiring already established (no new ctx methods added).
- `--format md` / table-rendering for the new subcommands (Phase-3 stick to `--format json` and the explicit `--csv` flag; M3 reporter work adds the rest).

## 4. Architecture

```text
┌──────────────────────────────────────────────────────────────┐
│  src/commands/analyze.ts                                     │
│    blast-radius ──▶ buildBlastRadius(db, target, opts)       │
│    layout       ──▶ buildLayoutModel(db, target)             │
│    styles       ──▶ buildStylesReport(db, {forEntity?})      │
│    graph        ──▶ buildGraph(db, {around?, depth?}) + exporters
│    risk         ──▶ rollupFileRisk OR computeRisk            │
└────────────────────────┬─────────────────────────────────────┘
                         │  reads from index
┌────────────────────────▼─────────────────────────────────────┐
│  src/analyzers/{blast-radius,layout,styles,graph,risk}.ts    │
│  src/risk/{factors,file-rollup}.ts                           │
│  src/analyzers/skin-constants.ts   (resolves §6.3 numerics)  │
│  src/analyzers/exporters/{json,dot,mermaid}.ts               │
└────────────────────────┬─────────────────────────────────────┘
                         │
┌────────────────────────▼─────────────────────────────────────┐
│  src/index/store.ts + repo.ts (existing, no changes)        │
│    tables: files / entities / relations / findings / meta    │
└────────────────────────▲─────────────────────────────────────┘
                         │  writes during sweep (unchanged)
┌────────────────────────┴─────────────────────────────────────┐
│  src/rules/wx-*.ts + registry.ts (EXISTING)                   │
│    16 M2 visitors emit Finding[] with buildFindingId          │
└──────────────────────────────────────────────────────────────┘
```

**Boundary rule:** analyzers read from the index only (no AST). No visitor is added in this phase. Codemods continue to use `CodemodContext`; the new analyzers are NOT consumed by codemods (codemod integration is M4 scope).

## 5. Acceptance criteria

Each is testable.

1. `src/analyzers/{blast-radius,layout,styles,graph,risk}.ts` and `src/risk/{factors,file-rollup}.ts` exist; each exports at least one named function.
2. `buildBlastRadius(db, { kind:'file', fileId }, { plannedWave })` returns a `BlastRadiusResult` for the L2 fixture (registry-leaky-wrapper + orders-consumer) with `impactedCount > 0`, `relationPath` containing the token `leaks(registry)`, and at least one row with `risk >= 3`.
3. `buildBlastRadius(..., { depth: 0 })` returns the trivial empty impact set (no transitive walks).
4. `buildBlastRadius(..., target=<dynamic-id-only file>)` returns the trivial empty impact set plus a warning `{ code:'DYNAMIC_ID', message:… }`.
5. `buildLayoutModel(db, <file>)` returns numeric `paddingY/paddingX` values for an `material` skin fixture and a documented warning for any non-numeric fallback.
6. `buildLayoutModel(db, <file>)` includes a node with `hazards.includes('resizer')` for the resizer fixture.
7. `buildStylesReport(db)` returns at least one `globalSelectors` row whose `specificity` is a positive integer matching the Webix selector pattern heuristic.
8. `buildStylesReport(db, { forEntity: <L2 wrapper entity> })` returns at least one `entityRow` whose `cssSelectors` is non-empty.
9. `computeRisk({ ...factorCtx, allFactorsMaxed: true })` returns `5`; `computeRisk({ ...factorCtx, allFactorsZero: true })` returns `0`.
10. `rollupFileRisk` at boundary inputs returns `'low'` (score 0), `'medium'` (score 21), `'high'` (score 46), `'critical'` (score 71).
11. `buildGraph(db, { around: 'id:ordersGrid', depth: 1 })` returns a non-empty subgraph containing the source node; `buildGraph(db)` (full) returns a stable, sorted emission across two consecutive calls (idempotency).
12. The `json`, `dot`, `mermaid` exporters each round-trip on a fixed corpus fixture: `JSON.parse(jsonExporter(typedGraph))` equals `typedGraph`; `dotExporter(...)` begins with `digraph TypedGraph {`; `mermaidExporter(...)` begins with `flowchart LR`.
13. `dewebix analyze blast-radius`, `analyze layout`, `analyze styles`, `analyze graph`, `analyze risk` no longer return `E_NOT_IMPLEMENTED_M2`.
14. `dewebix analyze risk --file <path> --fail-on 1` exits with code `1` when `fileRiskScore >= 1` and `0` otherwise (per risk matrix documentation in §10.2).
15. The `blast-radius` subcommand emits a CSV whose header matches the §8.2 column list byte-for-byte when `--csv <path>` is given.
16. Existing 577 tests remain green (no regressions).
17. The new tests bring the total to ≥ ~610 (≈33 new tests across files in D8).

## 6. Files & files-touched matrix

### Create
```
src/analyzers/blast-radius.ts                                   # NEW
src/analyzers/layout.ts                                         # NEW
src/analyzers/styles.ts                                         # NEW
src/analyzers/graph.ts                                          # NEW
src/analyzers/risk.ts                                           # NEW
src/analyzers/skin-constants.ts                                 # NEW (small lookup table)
src/analyzers/exporters/json.ts                                 # NEW
src/analyzers/exporters/dot.ts                                  # NEW
src/analyzers/exporters/mermaid.ts                              # NEW
src/risk/factors.ts                                             # NEW
src/risk/file-rollup.ts                                         # NEW
tests/unit/analyzers/blast-radius.test.ts                       # NEW
tests/unit/analyzers/layout.test.ts                             # NEW
tests/unit/analyzers/styles.test.ts                             # NEW
tests/unit/analyzers/graph.test.ts                              # NEW
tests/unit/analyzers/exporters/dot.test.ts                      # NEW
tests/unit/analyzers/exporters/mermaid.test.ts                  # NEW
tests/unit/risk/factors.test.ts                                 # NEW
tests/unit/risk/file-rollup.test.ts                             # NEW
tests/integration/analyze-blast-radius-l2.test.ts               # NEW
tests/integration/analyze-layout-skin-numeric.test.ts           # NEW
tests/integration/analyze-styles-coupling.test.ts               # NEW
tests/integration/analyze-graph-roundtrip.test.ts               # NEW
tests/integration/analyze-risk-fail-on.test.ts                  # NEW
tests/fixtures/corpus/app/layout/with-skin-constants.jsx        # NEW
tests/fixtures/corpus/app/layout/resizer-layout.jsx            # NEW
tests/fixtures/corpus/styles/webix-targeting.css                # NEW
tests/fixtures/corpus/app/styles/style-coupling.jsx             # NEW
```

### Modify
```
src/commands/analyze.ts        # wire 5 subcommands to real impls; remove 5 stubs
```

### Constraints (do not touch)
- `src/index/sql/0001-init.sql` — schema suffices.
- `src/util/hashing.ts` — keep both `findingIdHash` and `buildFindingId`.
- `src/scanners/parser-options.ts` — decorators encoding frozen.
- `src/codemods/context.ts` — already-landed API; do not change.
- `src/analyzers/{wrappers,dossiers,proxies,jet}.ts` — already shipped; do not touch.
- `src/commands/{refactor,sweep}.ts` — already shipped; do not touch.
- Existing M1/M2 analyze subcommands (`analyze component`, `analyze wrappers`, `analyze proxies`, `analyze jet`) — do not touch.

## 7. Verification

```bash
# Per-analyzer unit tests:
npm test -- --grep analyzers/blast-radius
npm test -- --grep analyzers/layout
npm test -- --grep analyzers/styles
npm test -- --grep analyzers/graph
npm test -- --grep analyzers/risk
npm test -- --grep risk/factors
npm test -- --grep risk/file-rollup

# Integration (sweep → analyze):
npm test -- --grep analyze-blast-radius-l2
npm test -- --grep analyze-layout-skin-numeric
npm test -- --grep analyze-styles-coupling
npm test -- --grep analyze-graph-roundtrip
npm test -- --grep analyze-risk-fail-on

# Full regression:
npm test
```

Manual smoke (on corpus):
```bash
dewebix sweep
dewebix analyze blast-radius id:orders --csv /tmp/blast.csv
head -1 /tmp/blast.csv                                    # must match §8.2 header
dewebix analyze layout tests/fixtures/corpus/app/layout/with-skin-constants.jsx --format json | jq '.numericResolution'
dewebix analyze styles --format json | jq '.globalSelectors[0].specificity'
dewebix analyze graph --format dot | head -5              # 'digraph TypedGraph {'
dewebix analyze graph --format mermaid | head -1          # 'flowchart LR'
dewebix analyze risk --file tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx --format json
dewebix analyze risk --file <low-risk-file> --fail-on 1   # exits 0
dewebix analyze risk --file <high-risk-file> --fail-on 1  # exits 1
```

## 8. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `findings.entity_id` is NULL; entity resolution by name match is brittle | High — `buildDossier`/`wrappers` already overcame; the new analyzers must follow the same pattern | Each new analyzer documents the resolution in its header and resolves via `entities` table by `(file_id, name)` matching; tests cover the missing-id path. |
| `relations` is sparsely populated; blast-radius walks findings instead | Medium — matches existing wrappers behavior | `buildBlastRadius` reads `WX-ID-DEF` (id-claim) and `WX-ID-REF` (id-reference) findings; the same `ID_DEF_PATTERN` / `extractIdFromSnippet` fallbacks reused from `wrappers.ts` are factored into `src/analyzers/_id-recovery.ts` (small shared helper). |
| Skin constants table is approximate (not Webix-blessed) | Low — spec §6.3 demands numerics; any number is more useful than a symbolic token | `skin-constants.ts` documents the source (public Webix `skins.js` exports) and uses `numericResolution: 'fallback-defaults'` plus a warning for any skin not in the documented set. |
| Resizer hazard detection depends on WX-VIEW sibling props, which the WX-LAYOUT visitor does not capture | Low — only one layout fixture needs to demonstrate the hazard | `layout.ts` derives hazards by string-scanning the parent `WX-VIEW` snippet within the same file (`autoheight`, `adjust`, `resizer`); documented fallback. |
| `--format md` / table rendering not implemented for new subcommands | Low — `--format json` and `--csv` cover immediate acceptance | Phase-3 sticks to JSON + CSV; md/table rendering lives with the M3 reporters work. |
| `--fail-on 0` becomes a trivial fail | Low — different from other commands | Default `--fail-on` is unset (no gate); explicit `--fail-on` is opt-in. Documented in `--help` and the spec. |
| Graph size on large repos could exceed JSON size budget | Low — corpus is small | `--around <entity>` filtering is the exit valve; document max-nodes hint. |
| New `analyze graph` exporters (DOT, Mermaid) might not render valid output for unusual entity names | Low — quoting only | Both exporters escape `\n`, `"`, `<`, `>` inside labels. |
| Test isolation: integration tests share `.dewebix/index.db` paths | Low — flakiness | Use `mkdtempSync(...)` per test (matches existing `sweep-end-to-end.test.ts` pattern). |
| 5 new analyzers may slow `analyze *` if all five share a query pattern | Low — each takes < 2 s on corpus | Add a `tests/integration/analyze-all-cold-budget.test.ts` that asserts `analyze {blast-radius,layout,styles,graph,risk}` each complete in < 2 s on the corpus (matches perf target in §16). |

## 9. Open questions (resolved as planning decisions)

1. **Entity-resolution helper.** Centralize a single `resolveEntityTarget(db, raw)` helper used by all five new subcommands and the existing `component`, `wrappers`, `proxies`?  **Decision: yes, in `src/analyzers/target-resolver.ts`** (≈30 LOC). Each new subcommand invokes it; existing subcommands stay unchanged to avoid regressions in Phase 3 — a follow-up Phase-4 ticket can migrate the existing three subcommands to the resolver once it's exercised.

2. **Skin constants source.** Embed an in-repo table or read from an external Webix package?  **Decision: in-repo table** (`src/analyzers/skin-constants.ts`). Webix is closed-source and not in `dependencies`; the table documents the source of each constant (public Webix `skins.js` exports).

3. **`analyze graph` size budget.** Default `--depth` for the full graph; needed cap on total nodes?  **Decision: full graph by default with `--around <entity>` as the BFS-limited filter**; `--depth` defaults to unbounded only with `--around`. Document `O(N+E)` cost in `--help`. (Matches §11 of the spec where graph traversal is wave-aware.)

4. **Should `analyze risk` ever auto-elevate level?** I.e., `analyze risk --file <high>` without `--fail-on`.  **Decision: no** — `--fail-on` is opt-in. `analyze risk` is a reporting command by default; gate behavior only fires with `--fail-on`.

5. **CSV writer implementation.** Use `csv-stringify` (new dep) or hand-rolled?  **Decision: hand-rolled** (the schema is small and stable; no escape edge cases for our column set). Spec §16 lists no new deps for this phase.

6. **Phase-numbering convention.** Use `phase-1`, `phase-2`, … or `phase-3a`–`phase-3e` (continuing from `m3-analyzers-cli-wiring`'s `phase-2a`–`phase-2c`)?  **Decision: `phase-3a`–`phase-3e`** (continuing sequence) in the phase-N.md filenames; the plan's section labels use letters `A`–`E` for readability.

These decisions are recorded here and do not block Phase-3 implementation; they are revisited only on reviewer request.
