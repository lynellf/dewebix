# Phase 3d — `graph` Analyzer + JSON/DOT/Mermaid Exporters

**Goal:** Land `src/analyzers/graph.ts` plus `src/analyzers/exporters/{json,dot,mermaid}.ts`. Wire `dewebix analyze graph` to the new implementation. Three exporters round-trippable / syntactically valid.

**Sequence:** Fourth sub-phase. Independent of 3a/3b/3c beyond reuse of the `target-resolver` (Phase 3a artifact).

## Tasks

### Task 3d.1 — Typed graph builder (`src/analyzers/graph.ts`)

**File to create:** `src/analyzers/graph.ts`

**Implementation outline:**

```ts
import type Database from 'better-sqlite3';
import { extractIdFromSnippet, extractIdsFromSource } from './_id-recovery.js';

export interface GraphNode {
  id: string;
  label: string;
  kind: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: 'references' | 'defines' | 'contains' | 'wraps' | 'leaks' | 'styles' | 'syncs_with' | 'binds' | 'saves_to' | 'loads_from';
  weight: number;
}

export interface TypedGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  generatedAt: string;
}

export interface GraphOpts {
  /** When set, BFS-limit the graph to ≤ depth hops around this entity id. */
  around?: string;
  /** Maximum depth when --around is set. Default: 3. */
  depth?: number;
}

export function buildGraph(
  db: Database.Database,
  opts: GraphOpts = {},
): TypedGraph { /* … */ }
```

**Algorithm:**
1. Read all `entities` rows → `nodes` (label = entity name, kind = entity kind).
2. Read all `relations` rows → `edges` (kind from the row; weight defaults to 1 for now).
3. Synthesize additional `references` edges from `WX-ID-DEF` (id claim) ↔ `WX-ID-REF` (id reference) findings using the same id-recovery helpers as 3a (`extractIdsFromSource`, `extractIdFromSnippet`).
4. **Deduplicate edges** by `(from, kind, to)` triplet — sort keys preserve order.
5. **Sort nodes** by `id` ascending; **sort edges** by `(from, kind, to)`.
6. **Apply `--around` BFS** if supplied: limit to nodes reachable within `depth` hops from the starting node; use the deterministic edge sort to break ties. Always include the starting node itself.
7. Set `generatedAt` to a fixed constant `"1970-01-01T00:00:00.000Z"` for snapshot stability (per spec §9 — "no timestamps inside `results`").
8. Emit `TypedGraph`.

**Edge-kind coverage:** the implemented set covers relations-typed (`references`, `defines`, `contains`) and findings-synthesized (`references` only — others are M3/M4 scope: `wraps`, `leaks`, `styles`, `syncs_with`, `binds`, `saves_to`, `loads_from` require WX-WRAPPER and WX-DP/SYNC/BIND relations rows that are deferred).

Documented in module header: "Graph builder reads relations from the index; edges beyond `references/defines/contains` are intentionally omitted until their backing rules/relations land."

**Acceptance:**
- [ ] `buildGraph(db)` returns stable emission across two calls (`JSON.stringify` byte-exact).
- [ ] `buildGraph(db, { around: 'id:orders', depth: 1 })` returns a subgraph containing `id:orders` and its 1-hop neighbors only.
- [ ] No graph edges reference node ids not in `nodes`.
- [ ] No timestamps leak into the result.

**Files touched:** `src/analyzers/graph.ts`.

**Estimated scope:** M (≈ 200 LOC).

### Task 3d.2 — Three exporters (`src/analyzers/exporters/{json,dot,mermaid}.ts`)

**Description:** Three pure-function exporters; each takes a `TypedGraph` and returns a `string`.

**File: `src/analyzers/exporters/json.ts` (≈ 25 LOC):**
```ts
export function exportJson(g: TypedGraph): string {
  return JSON.stringify(g, null, 2);
}
```
**Round-trip test asserts:** `JSON.parse(exportJson(g)) === g`.

**File: `src/analyzers/exporters/dot.ts` (≈ 60 LOC):**
```ts
function escapeLabel(s: string): string {
  return s.replace(/[\\"]/g, '\\$&');
}

export function exportDot(g: TypedGraph): string {
  const lines: string[] = ['digraph TypedGraph {'];
  lines.push('  rankdir=LR;');
  lines.push('  node [shape=box, fontname=monospace];');
  for (const n of g.nodes) {
    lines.push(`  "${escapeLabel(n.id)}" [label="${escapeLabel(n.label)} (${n.kind})"];`);
  }
  for (const e of g.edges) {
    lines.push(`  "${escapeLabel(e.from)}" -> "${escapeLabel(e.to)}" [label="${e.kind}"];`);
  }
  lines.push('}');
  return lines.join('\n');
}
```
**Shape test asserts:**
- First non-empty line is exactly `digraph TypedGraph {`.
- Last line is exactly `}`.
- Node count matches `g.nodes.length`.

**File: `src/analyzers/exporters/mermaid.ts` (≈ 60 LOC):**
```ts
function escapeLabel(s: string): string {
  return s.replace(/[\\"\n<>]/g, '\\$&');
}

export function exportMermaid(g: TypedGraph): string {
  const lines: string[] = ['flowchart LR'];
  for (const n of g.nodes) {
    lines.push(`  ${n.id.replace(/\W+/g, '_')}["${escapeLabel(n.label)} (${n.kind})"]`);
  }
  for (const e of g.edges) {
    const from = e.from.replace(/\W+/g, '_');
    const to = e.to.replace(/\W+/g, '_');
    const arrow = e.kind === 'defines' ? ' -->|defines|' : ' -->';
    lines.push(`  ${from}${arrow} ${to}`);
  }
  return lines.join('\n');
}
```
**Shape test asserts:**
- First line is exactly `flowchart LR`.
- Node declarations match `g.nodes.length`.

**Note on determinism:** all three exporters iterate over already-sorted `g.nodes` and `g.edges`, so output is stable.

**Acceptance:**
- [ ] All three exporters' unit tests green (`exporters/dot.test.ts`, `exporters/mermaid.test.ts`).
- [ ] Graph builder's round-trip test green (`graph.test.ts`).

**Files touched:** 3 exporter modules + 2 test files.

**Estimated scope:** S.

### Task 3d.3 — Tests (`graph.test.ts`, `exporters/{dot,mermaid}.test.ts`, `analyze-graph-roundtrip.test.ts`)

**Files to create:**

`tests/unit/analyzers/graph.test.ts` (≈ 4 tests):
- JSON round-trip idempotent.
- Full graph emission stable across two calls.
- `--around` BFS limit returns expected subgraph.
- Empty corpus returns empty graph.

`tests/unit/analyzers/exporters/dot.test.ts` (≈ 4 tests):
- First/last lines exact match.
- Node count matches.
- Edge label is the kind.
- Escape: label with `"` is backslash-escaped.

`tests/unit/analyzers/exporters/mermaid.test.ts` (≈ 4 tests):
- First line `flowchart LR` exact.
- Node count matches.
- Edge arrows chosen by kind (defines → `-->|defines|`, others → `-->`).
- Escape: `<>&` replaced.

`tests/integration/analyze-graph-roundtrip.test.ts` (≈ 1 test):
- Sweep corpus (incl. wrappers + styles fixtures) → `buildGraph(db).edges.length > 0` → `exportJson` → `JSON.parse` → deep-equal.
- `exportDot` and `exportMermaid` produce non-empty strings whose first-line is exact.

**Acceptance:**
- [ ] 13 tests green.
- [ ] Existing corpus yields ≥ 5 nodes and ≥ 1 edge.

**Files touched:** 4 test files.

**Estimated scope:** S.

### Task 3d.4 — CLI wiring (`src/commands/analyze.ts`)

Replace the `E_NOT_IMPLEMENTED_M2` body for the `graph` subcommand:

```ts
const graph = new Command('graph');
graph
  .description('[M2] Generate typed entity dependency graph')
  .option('--cwd <dir>', 'Working directory', process.cwd())
  .option('--around <entity>', 'BFS-limit to this entity id (id:foo / file:src/x.js)')
  .option('--depth <n>', 'Max depth with --around', '3')
  .option('--format <fmt>', 'Output format: json | dot | mermaid', 'json')
  .action((opts) => {
    const db = openStore(/* … */);
    try {
      const g = buildGraph(db, { around: opts.around, depth: parseDepth(opts.depth) });
      const out = opts.format === 'dot' ? exportDot(g)
                : opts.format === 'mermaid' ? exportMermaid(g)
                : exportJson(g);
      console.log(out);
    } finally { db.close(); }
  });
analyze.addCommand(graph);
```

**Acceptance:**
- [ ] `dewebix analyze graph --format json` exits 0 with valid JSON.
- [ ] `dewebix analyze graph --format dot | head -1` is `digraph TypedGraph {`.
- [ ] `dewebix analyze graph --format mermaid | head -1` is `flowchart LR`.
- [ ] `dewebix analyze graph --around id:orders --depth 1` exits 0 with filtered subgraph.
- [ ] Other four subcommands still stubbed (regression check).

**Files touched:** `src/commands/analyze.ts` (≈ 50 LOC).

## Verification

```bash
npm test -- --grep analyzers/graph
npm test -- --grep analyzers/exporters
npm test -- --grep analyze-graph-roundtrip
npm test
```

Manual smoke:
```bash
dewebix sweep
dewebix analyze graph --format json | jq '.edges | length'
dewebix analyze graph --format dot | head -5
dewebix analyze graph --format mermaid | head
dewebix analyze graph --around id:orders --depth 1
```

## Final exit conditions (3d)

- `dewebix analyze graph` exits 0 with valid output in `json`, `dot`, and `mermaid` formats.
- Graph emission is deterministic across re-runs (`JSON.stringify` byte-exact).
- All three exporters round-trip / shape-test green.
- 13 new tests green.
- Total now ≥ 613 tests.
