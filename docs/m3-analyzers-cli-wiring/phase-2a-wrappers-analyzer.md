# Phase 2a — Wrappers L0–L3 Classifier

**Goal:** Implement `src/analyzers/wrappers.ts` and verify it produces correct L-classifications against corpus fixtures.

**Sequence:** Land after Phase 1 (M2 visitors) — already done. Land before Phase 2b (dossiers/proxies) and Phase 2c (CLI wiring).

**Out of scope for this sub-phase (carry-over):**
- `src/analyzers/dossiers.ts` and `src/analyzers/proxies.ts` — sub-phase 2b.
- `src/commands/analyze.ts` wiring — sub-phase 2c.
- Round-trip integration tests — sub-phase 2c.
- L3 (data-entangled) detection — returns `'unknown'` until WX-DP/SYNC/BIND ship (documented Phase 2 behavior).

---

## What I Found (pre-plan investigation)

- **`src/analyzers/wrappers.ts` does NOT exist** (only `jet.ts` is in `src/analyzers/`).
- **`src/analyzers/types.ts` does NOT exist** — there is no shared analyzer-side types module yet; this sub-phase declares its own types inline.
- **`tests/fixtures/corpus/` does NOT exist** — fixtures are created from scratch in this sub-phase.
- **`src/index/types.ts` `EntityKind`** does not include `'wrapper'`. The sweep pipeline does NOT create entity rows for wrappers; `findings.entity_id` is always `null`. The wrappers analyzer therefore resolves entity IDs via **file-id + name match** against the `entities` table (treating wrapper components as best matched to the entity whose `kind` and `name` align with `data_json.componentName`).
- **`WX-WRAPPER.visitor`** (already shipped in Phase 1) emits `data_json` shaped as `{componentName, file, spanStart, spanEnd, heuristics[]}`. The `heuristics` array contains any of: `'useEffect-mount'`, `'useImperativeHandle'`, `'known-name'`, `'explicit-cleanup'`. The analyzer reads this shape directly via the `WxWrapperData` interface in `src/rules/finding-schemas.ts` (do NOT redefine the type).
- **`codemods-context.test.ts`** is the canonical in-memory SQLite seed pattern — uses `:memory:` with a hand-written schema literal. We mirror that pattern.

---

## Tasks

### Task 2a.1 — Create wrapper fixtures (5 files)

**Description:** Land the 4 L-classification wrapper fixtures plus 1 sibling consumer. These fixtures double as Phase 2c integration test inputs.

**Files to create:**

```
tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx           # L0
tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx   # L1
tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx   # L2 (file A)
tests/fixtures/corpus/app/wrappers/orders-consumer.jsx          # L2 (file B — sibling)
tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx   # L3-target → 'unknown'
```

The parent directory `tests/fixtures/corpus/app/wrappers/` must be created.

**Fixture content:**

```jsx
// sealed-wrapper.jsx — L0 (useEffect + webix.ui + container, no id: claim, no external $$('x') usage)
import { useEffect, useRef } from 'react';
export function Sealed({ rows }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
```

```jsx
// instance-leaky-wrapper.jsx — L1 (useImperativeHandle fires the L1 heuristic)
import { forwardRef, useImperativeHandle, useRef, useEffect } from 'react';
export const Leaky = forwardRef(({ rows }, ref) => {
  const inner = useRef(null);
  useEffect(() => webix.ui({ rows, container: inner.current }), []);
  useImperativeHandle(ref, () => inner.current);
  return <div ref={inner} />;
});
```

```jsx
// registry-leaky-wrapper.jsx — L2 (declares id: 'orders'; sibling file references via $$('orders'))
import { useEffect, useRef } from 'react';
export function OrdersGrid() {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'orders', container: ref.current, rows: [] }), []);
  return <div ref={ref} />;
}
```

```jsx
// orders-consumer.jsx — sibling of registry-leaky-wrapper.jsx; creates the external $$('orders') reference
import { $$ } from 'webix';
export const values = $$('orders').getValues();
```

```jsx
// data-entangled-wrapper.jsx — L3-target but Phase 2 returns 'unknown' (WX-DP/SYNC/BIND absent)
import { useEffect, useRef } from 'react';
export function DataEntangled({ rows, proxy }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'data', rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
```

**Acceptance criteria:**
- [ ] All 5 fixture files exist with the content above.
- [ ] `tests/fixtures/corpus/app/wrappers/` directory exists.
- [ ] Each fixture parses successfully with `parseSource(source, '.jsx')` (no Babel syntax errors) — covered indirectly when sweep runs over them in sub-phase 2c, but a quick `node -e "require('@babel/parser').parse(src,{sourceType:'module',plugins:['jsx']})"` smoke-test is enough for now.
- [ ] No imports of disallowed utilities.

**Verification:**
```bash
ls tests/fixtures/corpus/app/wrappers/
# → 5 files
```

**Estimated scope:** XS (5 files + dir creation, ~70 LOC total)

---

### Task 2a.2 — Implement `src/analyzers/wrappers.ts`

**Description:** Land the L0–L3 classifier. Reads `WX-WRAPPER`, `WX-ID-DEF`, `WX-ID-REF` findings + heuristics from `data_json`. Pure functions over the SQLite index (no AST traversal).

**File to create:** `src/analyzers/wrappers.ts`

**Public API (locked):**

```ts
import type Database from 'better-sqlite3';
import type { WxWrapperData } from '../rules/finding-schemas.js';

export type ClassifierLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'unknown';

export interface WrapperClassification {
  entityId: string;
  level: ClassifierLevel;
  blastRadius: string[];
  hazards: string[];
  externalContract: { props: string[]; callbacks: string[] };
}

/**
 * Classify a single wrapper entity.
 *
 * @param db       SQLite database handle (from openStore).
 * @param entityId Integer entity ID (from `entities` table).
 * @returns        Classification or null if no WX-WRAPPER finding exists
 *                 for the entity's file with a matching componentName.
 */
export function classifyOne(
  db: Database.Database,
  entityId: number,
): WrapperClassification | null;

/**
 * Classify all wrapper findings in the index.
 *
 * @param db SQLite database handle.
 * @returns  Array of classifications sorted by `entityId` (deterministic).
 *           Empty array if no WX-WRAPPER findings exist.
 */
export function classifyAll(
  db: Database.Database,
): WrapperClassification[];
```

**L-classification decision table (locked, implement per spec §D1):**

| Level  | Required evidence (all in wrapper's file unless noted) |
|--------|---------------------------------------------------------|
| `unknown` | No `WX-WRAPPER` finding for the entity. |
| `L0`   | `WX-WRAPPER` present; no `WX-ID-DEF` claim in the file OR no external `WX-ID-REF` to any claimed ID; no `useImperativeHandle` heuristic. |
| `L1`   | `WX-WRAPPER` present AND `data_json.heuristics` includes `'useImperativeHandle'`. |
| `L2`   | `WX-WRAPPER` present AND ≥1 `WX-ID-DEF` finding in the wrapper's file AND ≥1 `WX-ID-REF` finding **outside** the wrapper's file whose `entityId` matches one of the wrapper's claimed IDs. |
| `L3`   | **Deferred.** Phase 2 returns `'unknown'` for L3 candidates until WX-DP/SYNC/BIND ship. |

Decision order: L1 (heuristic) is checked BEFORE L2 (registry-leak), so a wrapper that triggers both `useImperativeHandle` and registers an external ID is classified `L1` (not `L2`). This matches the spec's "conservative bias" note.

**Entity resolution (locked):**

Because `findings.entity_id` is `null` in production and `EntityKind` does not include `'wrapper'`, resolution works as follows:

- `classifyOne(db, entityId)`:
  1. `SELECT id, kind, name, file_id FROM entities WHERE id = ?` — if no row, return `null`.
  2. `SELECT finding_id, data_json FROM findings WHERE file_id = ? AND rule = 'WX-WRAPPER'` — pick the row whose `data_json.componentName` matches `entities.name`. If none, return `null`.
  3. Compute classification from that finding's `data_json` + the wrapper's `file_id`.
  4. Return `{ entityId: String(entityId), level, blastRadius, hazards, externalContract }`.

- `classifyAll(db)`:
  1. `SELECT file_id, finding_id, data_json FROM findings WHERE rule = 'WX-WRAPPER'`.
  2. For each row, try `SELECT id, name FROM entities WHERE file_id = ? AND name = <data_json.componentName>` — if found, use that `id`; else use a synthetic `entityId` of the form `file:<file_id>:name:<componentName>`. (Synthetic IDs are stable across calls and never collide with real integer IDs because of the `file:` prefix.)
  3. Compute classification.
  4. Sort by `entityId` lexicographically before returning.

**`blastRadius` computation (locked):**

For each wrapper classification:
1. Get IDs claimed by the wrapper: `SELECT DISTINCT entity_id FROM findings WHERE file_id = ? AND rule = 'WX-ID-DEF'` (note `entity_id` is `null` in production; fall back to parsing `data_json.webixContext` and the AST path to derive the id value). **Implementation simplification**: parse `data_json.webixContext` only; if it yields no IDs, fall back to scanning the wrapper file's source for `id:\s*['"]([^'"]+)['"]` literal patterns. Document this fallback in the source comment.
2. Get external references: `SELECT DISTINCT file_id FROM findings WHERE file_id != ? AND rule = 'WX-ID-REF' AND <id_value> IN <wrapper IDs>`. SQLite has no `IN` against dynamic parsed values without `json_each`; build a placeholder list and bind.
3. Return the **file paths** of those external references (look up via `files.path`) as `blastRadius`. Empty array if none.

**`hazards` (locked):**

| Level      | hazards                                  |
|------------|------------------------------------------|
| `L0`       | `[]`                                     |
| `L1`       | `['useImperativeHandle-exposure']`       |
| `L2`       | `['registry-leak', 'blast-radius']`      |
| `L3`       | `['data-entangle']` (when detected)      |
| `unknown`  | `[]`                                     |

**`externalContract` (locked, best-effort):**

- `props`: scan `WX-EVENT` findings in the wrapper's file → distinct `data_json.handlerName` values.
- `callbacks`: scan `WX-EVENT-HANDLER` findings in the wrapper's file → flattened `data_json.calls[]` values, deduplicated.
- If neither rule has findings, both arrays are empty.

**SQL access (locked convention):**

Use raw `better-sqlite3` prepared statements (matches `CodemodContext` style and the senior plan's "do NOT use IndexRepository for read-only queries" rule). One statement per query; bind parameters via positional `?`.

**Acceptance criteria:**
- [ ] `classifyOne` returns `null` for an entity id that does not exist.
- [ ] `classifyOne` returns `null` for an entity whose file has no `WX-WRAPPER` finding.
- [ ] `classifyOne` returns a `WrapperClassification` matching the documented shape for valid wrappers.
- [ ] `classifyAll` returns `[]` when no `WX-WRAPPER` findings exist.
- [ ] `classifyAll` returns one entry per `WX-WRAPPER` finding, sorted by `entityId`.
- [ ] `classifyAll` returns synthetic `file:<file_id>:name:<componentName>` IDs for wrappers without a matching entity row.
- [ ] All 5 levels (`'L0'`, `'L1'`, `'L2'`, `'L3'`, `'unknown'`) are reachable through the unit tests.
- [ ] `blastRadius` is non-empty for `registry-leaky-wrapper.jsx` paired with `orders-consumer.jsx`.
- [ ] `hazards` matches the table above per level.
- [ ] No new third-party dependencies.
- [ ] TypeScript compiles with `npm run build`.
- [ ] File imports `WxWrapperData` from `../rules/finding-schemas.js` (single source of truth).

**Verification:**
```bash
npm run build                                    # TypeScript compiles
npx vitest run tests/unit/analyzers/wrappers.test.ts   # unit tests pass
```

**Estimated scope:** M (1 file, ~180 LOC including comment header)

---

### Task 2a.3 — Write `tests/unit/analyzers/wrappers.test.ts`

**Description:** Land the unit tests for the wrappers analyzer. Use in-memory SQLite (`better-sqlite3 `:memory:`) populated directly via prepared statements — mirrors `tests/integration/codemods-context.test.ts`. This keeps tests fast and isolates the analyzer from sweep logic.

**File to create:** `tests/unit/analyzers/wrappers.test.ts`

**Test categories (locked, 6 tests total):**

1. **Positive — L0:**
   - Seed: `files` row + `entities` row (`kind='view'`, `name='Sealed'`) + `WX-WRAPPER` finding (`data_json.heuristics: ['useEffect-mount']`, `componentName: 'Sealed'`) in same file.
   - Assertion: `classifyOne(db, entityId)` → `{ level: 'L0', hazards: [], blastRadius: [], externalContract: { props: [], callbacks: [] } }`.

2. **Positive — L1:**
   - Seed: same as above but `data_json.heuristics: ['useEffect-mount', 'useImperativeHandle']`.
   - Assertion: `level === 'L1'`, `hazards` includes `'useImperativeHandle-exposure'`.

3. **Positive — L2 (blast radius):**
   - Seed: two `files` rows (wrapper + consumer), one entity per file, one `WX-WRAPPER` finding in the wrapper file with no `useImperativeHandle`, one `WX-ID-DEF` finding (claims `'orders'`), one `WX-ID-REF` finding in the consumer file (references `'orders'`).
   - Assertion: `level === 'L2'`, `hazards` includes `'registry-leak'` and `'blast-radius'`, `blastRadius` non-empty and contains the consumer's file path.

4. **Negative — no WX-WRAPPER finding:**
   - Seed: entity row in file with NO `WX-WRAPPER` finding (only `WX-VIEW`).
   - Assertion: `classifyOne(db, entityId)` returns `null`.

5. **Negative — empty index:**
   - Seed: empty DB (just schema).
   - Assertion: `classifyAll(db)` returns `[]`.

6. **Negative — unknown heuristics:**
   - Seed: `WX-WRAPPER` finding with `heuristics: []` (empty array — possible if WX-WRAPPER visitor ever emits a degenerate finding) OR `heuristics: ['explicit-cleanup']` only.
   - Assertion: `level === 'L0'` (default fallback), `hazards: []`.

**Test pattern (locked):**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { classifyOne, classifyAll } from '../../../src/analyzers/wrappers.js';

let db: Database.Database;

/** Mirror src/index/sql/0001-init.sql verbatim. */
function applySchema(database: Database.Database): void {
  database.exec(`
    CREATE TABLE files (
      id INTEGER PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      hash TEXT NOT NULL,
      lang TEXT NOT NULL,
      loc INTEGER NOT NULL DEFAULT 0,
      scanned_at TEXT NOT NULL
    );
    CREATE TABLE entities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      span_start INTEGER NOT NULL,
      span_end INTEGER NOT NULL,
      data_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE findings (
      finding_id TEXT PRIMARY KEY,
      rule TEXT NOT NULL,
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      span_start INTEGER NOT NULL,
      span_end INTEGER NOT NULL,
      entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
      risk INTEGER NOT NULL DEFAULT 0,
      confidence TEXT NOT NULL,
      data_json TEXT NOT NULL DEFAULT '{}',
      snippet TEXT NOT NULL DEFAULT ''
    );
  `);
}

/** Insert a file row. Returns the new file id. */
function insertFile(database: Database.Database, path: string): number {
  const info = database
    .prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at)
       VALUES (?, ?, ?, 0, ?)`,
    )
    .run(path, 'hash-' + path, path.endsWith('.jsx') ? 'jsx' : 'js', new Date().toISOString());
  return Number(info.lastInsertRowid);
}

/** Insert an entity row. Returns the new entity id. */
function insertEntity(
  database: Database.Database,
  kind: string,
  name: string,
  fileId: number,
): number {
  const info = database
    .prepare(
      `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
       VALUES (?, ?, ?, 0, 100, '{}')`,
    )
    .run(kind, name, fileId);
  return Number(info.lastInsertRowid);
}

/** Insert a finding row. */
function insertFinding(
  database: Database.Database,
  findingId: string,
  rule: string,
  fileId: number,
  dataJson: Record<string, unknown>,
  entityId: number | null = null,
): void {
  database
    .prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, 0, 100, ?, 0, 'medium', ?, '')`,
    )
    .run(findingId, rule, fileId, entityId, JSON.stringify(dataJson));
}

beforeEach(() => {
  db = new Database(':memory:');
  applySchema(db);
});

afterEach(() => {
  db.close();
});

describe('classifyOne', () => {
  // ... 4 tests ...
});

describe('classifyAll', () => {
  // ... 2 tests ...
});
```

**Acceptance criteria:**
- [ ] All 6 tests pass.
- [ ] Schema literal is a byte-equivalent mirror of `src/index/sql/0001-init.sql` (diff-checked in code review).
- [ ] No regressions in `npm test` (existing tests still green).
- [ ] Tests are deterministic and do not depend on filesystem state.
- [ ] No imports from `src/commands/sweep.ts` or `src/analyzers/jet.ts`.

**Verification:**
```bash
npx vitest run tests/unit/analyzers/wrappers.test.ts
npm test -- --grep analyzers/wrappers
npm test                                         # full suite green
```

**Estimated scope:** S (1 file, ~250 LOC)

---

## Checkpoint — End of Sub-phase 2a

```bash
# All Phase 2a tests pass:
npx vitest run tests/unit/analyzers/wrappers.test.ts

# No regressions:
npm test

# CLI still emits E_NOT_IMPLEMENTED_M2 (this is correct for sub-phase 2a):
dewebix analyze wrappers
```

**After this sub-phase:**
- 4 wrapper fixtures + 1 sibling exist on disk at `tests/fixtures/corpus/app/wrappers/`.
- `src/analyzers/wrappers.ts` is implemented + tested (pure-function analyzer).
- The CLI still emits `E_NOT_IMPLEMENTED_M2` for `analyze wrappers` (sub-phase 2c wires it).
- 6 new tests pass; total ≥550.

---

## Risks & mitigations

- **Risk:** In-memory SQLite schema drift from `0001-init.sql`. *Mitigation:* the `applySchema()` helper mirrors the SQL verbatim; code review verifies byte-equivalence before merge.
- **Risk:** `classifyAll` returns entries in non-deterministic order. *Mitigation:* sort by `entityId` lexicographically before returning (locked above).
- **Risk:** L3 detection never fires in Phase 2. *Mitigation:* documented behavior — fixture `data-entangled-wrapper.jsx` is asserted to return `'unknown'` (out of scope for unit tests in 2a; asserted in sub-phase 2c integration tests).
- **Risk:** `WX-ID-DEF.data_json` does not contain the id value directly (it has `webixContext` and `viewType` only) — blast-radius id-matching requires parsing the AST span to recover the literal id. *Mitigation:* document the fallback (regex over source slice) in the source; if the fallback proves brittle, fall back to a SQLite join on `relations` table (Phase 3 territory).
- **Risk:** `CodemodContext.getWrapperLevelById` reads `findings.data_json.level` directly, but the WX-WRAPPER visitor does not populate `level`. **This is a known integration gap** carried over to a follow-up concern (sub-phase 2c wiring or post-Phase-2 cleanup). Sub-phase 2a ships the pure analyzer that computes level on demand; a write-back step (run analyzer → persist `level`/`blastRadius`/`hazards` into `findings.data_json`) is a deferred decision. *Out of scope for 2a.*

---

## Commit guidance

```
test(fixtures): L0/L1/L2 wrapper fixtures + orders-consumer reference
feat(analyzers): wrappers L0-L3 classifier (classifyOne / classifyAll)
test(analyzers): wrappers unit tests on corpus fixtures
```

(Three atomic commits; fixtures first to enable test runs, then implementation, then tests.)

---

## Open questions the planner could not resolve

These are flagged for the implementer / reviewer; they do not block 2a:

1. **`blastRadius` element type.** Spec §D1 says `string[]` ("entity IDs that break"). Plan §D1 above returns **file paths**. Recommendation: keep file paths (more useful for CLI consumers); revisit if a downstream consumer wants entity IDs.
2. **`externalContract.props` derivation.** Spec §D1 says scan WX-EVENT handlerNames. WX-EVENT in our schema has `data_json.eventName` AND `data_json.handlerName` — the implementer must decide which one to surface. Recommendation: `handlerName` (it's the function name, which matches "props" semantics for refactor).
3. **Synthetic entityId format.** `file:<file_id>:name:<componentName>` is a stable, prefix-distinguished format that cannot collide with integer entity IDs. A reviewer may prefer a different shape; the implementer should keep this format unless a reviewer requests a change.