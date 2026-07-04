# Phase 3a — `blast-radius` Analyzer + CLI Wiring

**Goal:** Land `src/analyzers/blast-radius.ts` and the shared `_id-recovery` + `target-resolver` helpers, plus fixtures and tests. Wire `dewebix analyze blast-radius` to the new implementation. Verify with the existing L2 fixture (`wrappers/{registry-leaky-wrapper.jsx,orders-consumer.jsx}`).

**Sequence:** First sub-phase. Independent of 3b–3e. After this: `dewebix analyze blast-radius` is no longer an `E_NOT_IMPLEMENTED_M2` stub.

## Tasks

### Task 3a.1 — Shared helpers (`_id-recovery.ts`, `target-resolver.ts`)

**Description:** Two small helper modules that the new analyzers reuse. The wrappers analyzer's existing inlined copies are NOT migrated in Phase 3 (avoid regression risk); a follow-up Phase-4 ticket tracks consolidation.

**Files to create:**

`src/analyzers/_id-recovery.ts` (≈30 LOC):
```ts
/**
 * Phase-3 shared id-recovery helpers.
 * Mirrors the patterns inlined in src/analyzers/wrappers.ts: extracts id literals
 * from `id: 'foo'` source slices and `$$('foo')` snippets emitted by WX-ID-REF.
 *
 * NOT a public surface — prefix `_`. The wrappers analyzer keeps its own copies
 * for now (documented duplication). Promote to public and migrate wrappers in
 * Phase-4 once other dependents exist (currently 0).
 *
 * Both helpers are pure functions — no DB access.
 */

const ID_DEF_PATTERN = /id:\s*['"]([^'"]+)['"]/g;
export function extractIdsFromSource(source: string): string[] {
  const ids: string[] = [];
  ID_DEF_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ID_DEF_PATTERN.exec(source)) !== null) ids.push(m[1]);
  return ids;
}

const ID_REF_SNIPPET_PATTERN = /\$\$\(['"]([^'"]+)['"]/g;
export function extractIdFromSnippet(snippet: string): string | null {
  ID_REF_SNIPPET_PATTERN.lastIndex = 0;
  const m = ID_REF_SNIPPET_PATTERN.exec(snippet);
  return m ? m[1] : null;
}
```

`src/analyzers/target-resolver.ts` (≈50 LOC):
```ts
/**
 * Phase-3 entity-target resolver.
 * Accepts:
 *   - 'id:<name>'           →  WX-ID-DEF in any file → set of finding + entity
 *   - 'proto:<name>'        →  WX-PROTO `data.name` row → entity
 *   - 'proxy:<name>'        →  WX-PROXY-DEF `data.name` row → entity (loose)
 *   - 'wrapper:<path>#<name>' → entity by file path + name
 *   - 'file:<path>'         → file row
 *   - bare integer entity id
 *   - bare file path        → file row (best-effort)
 */

export type ResolvedTarget =
  | { kind: 'entity'; entityId: number; name: string; fileId: number }
  | { kind: 'file'; fileId: number; path: string }
  | { kind: 'unresolved'; raw: string };

export function resolveTarget(
  db: import('better-sqlite3').Database,
  raw: string,
): ResolvedTarget { /* … */ }
```

**Acceptance:**
- [ ] Two files exist with the named exports.
- [ ] Each pure function has ≥1 unit test in `tests/unit/analyzers/_id-recovery.test.ts` (created in 3a.2) covering the empty source / no-match / multiple-matches cases.

**Files touched:** `src/analyzers/_id-recovery.ts`, `src/analyzers/target-resolver.ts`.

**Estimated scope:** XS.

### Task 3a.2 — `src/analyzers/blast-radius.ts`

**Description:** Implement the blast-radius findings walk. Reads `WX-ID-DEF` ↔ `WX-ID-REF` findings; computes transitive impact set; emits the §8.2 CSV row shape and the `BlastRadiusResult` envelope.

**File to create:** `src/analyzers/blast-radius.ts`

**Implementation outline:**

```ts
import { readFileSync } from 'node:fs';
import type Database from 'better-sqlite3';
import { extractIdsFromSource, extractIdFromSnippet } from './_id-recovery.js';
import { resolveTarget, type ResolvedTarget } from './target-resolver.js';

export interface BlastRadiusRow {
  targetId: string;
  targetType: string;
  impactedId: string;
  impactedType: string;
  relationPath: string;
  file: string;
  startLine: number;
  endLine: number;
  risk: 0 | 1 | 2 | 3 | 4 | 5;
  riskFactors: string[];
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

export interface BlastRadiusOpts {
  depth?: number;
  plannedWave?: (filePath: string) => number | null;
}

export function buildBlastRadius(
  db: Database.Database,
  target: ResolvedTarget,
  opts: BlastRadiusOpts = {},
): BlastRadiusResult { /* … */ }

/** Convert a BlastRadiusResult to a CSV string per §8.2 column header. */
export function toBlastRadiusCsv(r: BlastRadiusResult): string { /* … */ }
```

**Algorithm (findings walk, NOT relations walk):**

1. Resolve target → starting file(s) + entities.
2. Collect `WX-ID-DEF` findings for each starting file; recover id literals via `extractIdsFromSource`.
3. BFS over `WX-ID-REF` findings indexed by file:
   - For each `WX-ID-REF` finding in file `F`, extract its referenced id.
   - If the id is in the set of "claimed ids" reachable from the target, add `F` and the next-hop id claimer to the impact set.
   - Track `relationPath` tokens (`references`, `defines(id:foo)`, `wraps`, `leaks(L0|L1|L2)`).
4. Depth default `3`; `depth=0` returns empty impact set (trivial); `depth >= 5` emits a warning.
5. Per-row risk: sum of factor tokens along the path (`leaky-wrapper;registry-fanout;layout-hazard`), clamped 0..5.
6. Sort: rows by `risk` desc, then `impactedId` asc.
7. Warnings: dynamic-id references emit `{ code:'DYNAMIC_ID', message:… }`.

**Constraints:**
- Read-only. No file mutations.
- No re-parse of source; only id literals recovered via regex (matches `wrappers.ts` pattern).
- Sort deterministic.

**Acceptance criteria:**
- [ ] `buildBlastRadius(db, {kind:'file',fileId:<L2>}, {depth:3})` returns ≥1 row with `relationPath` containing `leaks(registry)` (per spec §17).
- [ ] `buildBlastRadius(db, t, {depth:0})` returns empty `rows` plus `impactedCount: 0`.
- [ ] `buildBlastRadius(db, <dynamic-id-only target>, {depth:3})` returns `rows: []` and `warnings: [{ code:'DYNAMIC_ID', message:… }]`.
- [ ] CSV header byte-exactly: `target_id,target_type,impacted_id,impacted_type,relation_path,file,start_line,end_line,risk,risk_factors,suggested_wave,notes`.
- [ ] Rows sorted by `risk` desc, then `impactedId` asc (deterministic).

**Files touched:** `src/analyzers/blast-radius.ts`.

**Estimated scope:** M (1 file, ≈ 200 LOC).

### Task 3a.3 — Tests (`blast-radius.test.ts`, `_id-recovery.test.ts`, `analyze-blast-radius-l2.test.ts`)

**Description:** Unit tests for the new module + helpers + one integration test exercising sweep → blast-radius on the L2 fixture pair.

**Files to create:**

`tests/unit/analyzers/_id-recovery.test.ts` (≈ 4 tests):
- `extractIdsFromSource` empty / single-quote / double-quote / multiple-matches / non-id patterns ignored.

`tests/unit/analyzers/blast-radius.test.ts` (≈ 5 tests):
- L2-fixture: `relationPath` contains `leaks(registry)`.
- `depth:0` returns empty impact set.
- Dynamic-id target emits warning.
- Sort order stable across two calls.
- CSV header matches §8.2 byte-exact.

`tests/integration/analyze-blast-radius-l2.test.ts` (≈ 1 test):
- Uses `tests/helpers/schema-mirror.ts` plus a tmp repo with `registry-leaky-wrapper.jsx` + `orders-consumer.jsx`.
- `dewebix sweep` → DB populated.
- `dewebix analyze blast-radius wrapper:registry-leaky-wrapper.jsx#RegistryLeakyWrapper --csv /tmp/blast.csv` (via the CLI body, not subprocess) → CSV header correct, ≥1 row with `risk >= 3`.

**Schema-mirror helper (`tests/helpers/schema-mirror.ts`):**

Extracts the in-line schema mirror from `tests/unit/analyzers/wrappers.test.ts` into a shared helper. Subsequent unit tests (3b/3c/3d/3e) import it; `wrappers.test.ts` keeps its own copy (no Phase-3 changes there).

**Acceptance:**
- [ ] Tests green.
- [ ] `tests/unit/analyzers/blast-radius.test.ts` exists.
- [ ] `tests/integration/analyze-blast-radius-l2.test.ts` exists.

**Files touched:** `tests/unit/analyzers/{_id-recovery,blast-radius}.test.ts`, `tests/integration/analyze-blast-radius-l2.test.ts`, `tests/helpers/schema-mirror.ts`.

**Estimated scope:** S (3 files + 1 shared helper, ≈ 250 LOC).

### Task 3a.4 — CLI wiring (`src/commands/analyze.ts`)

**Description:** Replace the `E_NOT_IMPLEMENTED_M2` body for the `blast-radius` subcommand.

**File to modify:** `src/commands/analyze.ts`

**Body sketch:**

```ts
const blastRadius = new Command('blast-radius');
blastRadius
  .description('[M2] Analyze blast radius of an entity/file')
  .argument('<target>', 'Target: id:<name> | file:<path> | wrapper:<path>#<name> | bare path/int')
  .option('--cwd <dir>', 'Working directory', process.cwd())
  .option('--depth <n>', 'Max traversal depth (default 3)', '3')
  .option('--csv <path>', 'Write CSV per §8.2 to this path')
  .option('--format <fmt>', 'Output format: json | table', defaultFormat())
  .action((target: string, opts: Record<string, unknown>) => { /* … */ });
analyze.addCommand(blastRadius);
```

`defaultFormat()` returns `'json'` on non-TTY, `'table'` on TTY (matches existing convention).

**Acceptance:**
- [ ] `dewebix analyze blast-radius wrapper:registry-leaky-wrapper.jsx#RegistryLeakyWrapper` exits 0 with non-empty rows.
- [ ] `dewebix analyze blast-radius id:orders --csv /tmp/blast.csv` writes a CSV whose header matches §8.2 byte-exact.
- [ ] `dewebix analyze blast-radius` with no index prints `E_NO_INDEX` (exit 5).
- [ ] `dewebix analyze blast-resolution nonexistentFoo` prints `E_NOT_FOUND` (exit 6).
- [ ] The other four subcommands (`layout`, `styles`, `graph`, `risk`) still emit `E_NOT_IMPLEMENTED_M2` (regression check).

**Files touched:** `src/commands/analyze.ts` (≈ 60 LOC added).

**Estimated scope:** S.

### Task 3a.5 — Fixtures

The existing `tests/fixtures/corpus/app/wrappers/{registry-leaky-wrapper.jsx,orders-consumer.jsx}` pair is reused. No new fixture files in this sub-phase.

## Verification

```bash
npm test -- --grep analyzers/blast-radius
npm test -- --grep analyzers/_id-recovery
npm test -- --grep analyze-blast-radius-l2
npm test
```

Manual smoke:
```bash
dewebix sweep
dewebix analyze blast-radius wrapper:registry-leaky-wrapper.jsx#RegistryLeakyWrapper --format json | head
dewebix analyze blast-radius id:orders --csv /tmp/blast.csv
head -1 /tmp/blast.csv   # §8.2 header
wc -l /tmp/blast.csv     # ≥1 row
```

## Final exit conditions (3a)

- `dewebix analyze blast-radius` exits 0 on the L2 fixture; relationPath contains `leaks(registry)` per acceptance test.
- CSV header byte-exact match.
- Two new unit tests + one integration test green.
- `_id-recovery.ts` and `target-resolver.ts` exist, in the registry's reach but not in its public surface.
- All four other analyze subcommands still stubbed (verified by negative regression test).
- 577 baseline tests remain green; total now ≥ 580.
