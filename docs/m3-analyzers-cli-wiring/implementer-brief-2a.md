# Implementer Brief — Sub-phase 2a: Wrappers L0–L3 Classifier

**Plan:** [`phase-2a-wrappers-analyzer.md`](./phase-2a-wrappers-analyzer.md) — read this first.
**Spec:** [`spec.md`](./spec.md) §D1, §2 (L-classification decision table).
**Prior phase:** `docs/m4-unblock/phase-2-wrapper-classification.md` (the older plan that 2a supersedes for this sub-phase).

## TL;DR

Implement **`src/analyzers/wrappers.ts`** — a pure-function SQLite reader that classifies wrappers as `L0` / `L1` / `L2` / `L3` / `unknown` from `WX-WRAPPER`, `WX-ID-DEF`, `WX-ID-REF` findings. Plus 5 corpus fixtures under `tests/fixtures/corpus/app/wrappers/` and 6 unit tests under `tests/unit/analyzers/wrappers.test.ts`. **Do NOT touch `src/commands/analyze.ts`, `src/codemods/context.ts`, `src/rules/*`, or `src/index/*`** — those are owned by sub-phases 2c, 4, 1, and Phase 1 respectively.

## Locked files

| Action | Path | Notes |
|---|---|---|
| **CREATE** | `src/analyzers/wrappers.ts` | Public API below; pure-function; raw `better-sqlite3` queries. |
| **CREATE** | `tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx` | L0 fixture. |
| **CREATE** | `tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx` | L1 fixture. |
| **CREATE** | `tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx` | L2 fixture (file A). |
| **CREATE** | `tests/fixtures/corpus/app/wrappers/orders-consumer.jsx` | L2 sibling (file B); produces the external `$$('orders')` reference. |
| **CREATE** | `tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx` | L3-target fixture; not directly asserted in 2a unit tests (deferred to 2c integration). |
| **CREATE** | `tests/unit/analyzers/wrappers.test.ts` | 6 unit tests using `:memory:` SQLite. |

**NOT TOUCHED in this sub-phase:** `src/commands/analyze.ts`, `src/analyzers/dossiers.ts`, `src/analyzers/proxies.ts`, `src/codemods/context.ts`, `src/codemods/wrapper.ts`, `src/index/types.ts`, `src/rules/*`.

## Public API (verbatim, copy-paste into `wrappers.ts`)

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

export function classifyOne(
  db: Database.Database,
  entityId: number,
): WrapperClassification | null;

export function classifyAll(
  db: Database.Database,
): WrapperClassification[];
```

## L-classification decision order (locked)

```
1. No WX-WRAPPER finding for entity's file+name → 'unknown'
2. data_json.heuristics includes 'useImperativeHandle' → 'L1'
3. ≥1 WX-ID-DEF in wrapper file AND ≥1 WX-ID-REF outside wrapper file
   whose id matches a WX-ID-DEF id → 'L2'
4. else → 'L0'
(L3 is unreachable in Phase 2 — return 'unknown' for L3 candidates.)
```

## Entity resolution (because `findings.entity_id` is null and `EntityKind` has no `'wrapper'`)

- **`classifyOne(db, entityId)`:** look up `entities.id = entityId` → use its `file_id` + `name`; find the `WX-WRAPPER` finding where `file_id = ?` AND `data_json.componentName = name`. If no entity row, return `null`. If no WX-WRAPPER finding matches, return `null`.
- **`classifyAll(db)`:** iterate all `WX-WRAPPER` findings. For each, attempt `entities WHERE file_id = ? AND name = <componentName>`. If found, use `String(entity.id)` as `entityId`. If not found, synthesize `entityId = ` `file:<file_id>:name:<componentName>`. Sort results lexicographically by `entityId`.

## Hazards table (locked)

| Level | hazards |
|---|---|
| `L0` / `unknown` | `[]` |
| `L1` | `['useImperativeHandle-exposure']` |
| `L2` | `['registry-leak', 'blast-radius']` |
| `L3` (deferred) | `['data-entangle']` |

## `externalContract` (locked)

- `props`: distinct `data_json.handlerName` values from `WX-EVENT` findings in the wrapper's file.
- `callbacks`: flattened + deduplicated `data_json.calls[]` from `WX-EVENT-HANDLER` findings in the wrapper's file.
- Empty arrays if no such findings.

## `blastRadius` (locked)

1. Collect IDs claimed by the wrapper from `WX-ID-DEF` findings in the wrapper's file. **Trick:** `data_json` for `WX-ID-DEF` only has `{webixContext, viewType}` — the id literal is in the source. **Fallback:** read the wrapper file's source via `files.path` + `node:fs`, regex-scan for `id:\s*['"]([^'"]+)['"]`, collect matches. Document this fallback in the source comment.
2. Find `WX-ID-REF` findings in **other** files whose id matches one of the claimed ids. (Apply the same source-regex fallback to recover id values from `WX-ID-REF.data_json.dynamic` / parse `data_json.members` — but for the Phase 2 corpus the literal string is in the snippet, so a substring scan of `snippet` works as a pragmatic fallback. Document this.)
3. Return the **file paths** (lookup via `files.path`) of those external-reference findings.

## Fixture content (locked, copy-paste)

**`sealed-wrapper.jsx`:**
```jsx
import { useEffect, useRef } from 'react';
export function Sealed({ rows }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
```

**`instance-leaky-wrapper.jsx`:**
```jsx
import { forwardRef, useImperativeHandle, useRef, useEffect } from 'react';
export const Leaky = forwardRef(({ rows }, ref) => {
  const inner = useRef(null);
  useEffect(() => webix.ui({ rows, container: inner.current }), []);
  useImperativeHandle(ref, () => inner.current);
  return <div ref={inner} />;
});
```

**`registry-leaky-wrapper.jsx`:**
```jsx
import { useEffect, useRef } from 'react';
export function OrdersGrid() {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'orders', container: ref.current, rows: [] }), []);
  return <div ref={ref} />;
}
```

**`orders-consumer.jsx`:**
```jsx
import { $$ } from 'webix';
export const values = $$('orders').getValues();
```

**`data-entangled-wrapper.jsx`:**
```jsx
import { useEffect, useRef } from 'react';
export function DataEntangled({ rows, proxy }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'data', rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
```

## Unit test pattern (locked, copy-paste into `tests/unit/analyzers/wrappers.test.ts`)

Use `:memory:` SQLite + a verbatim copy of `src/index/sql/0001-init.sql` schema (the `applySchema` helper in the plan doc). Helper functions `insertFile`, `insertEntity`, `insertFinding` keep test setup terse.

Six tests:
1. L0 — `heuristics: ['useEffect-mount']` → `{level:'L0', hazards:[], blastRadius:[]}`.
2. L1 — `heuristics: ['useEffect-mount', 'useImperativeHandle']` → `{level:'L1', hazards:['useImperativeHandle-exposure']}`.
3. L2 — wrapper file + WX-ID-DEF (id `'orders'`) + sibling file with WX-ID-REF (id `'orders'`) → `{level:'L2', hazards:['registry-leak','blast-radius'], blastRadius:[<consumer path>]}`.
4. Negative — entity with no WX-WRAPPER → `classifyOne` returns `null`.
5. Negative — empty DB → `classifyAll` returns `[]`.
6. Negative — WX-WRAPPER with empty `heuristics` → falls through to `L0`.

## Verification

```bash
# Type-check:
npm run build

# New unit tests:
npx vitest run tests/unit/analyzers/wrappers.test.ts

# Full regression:
npm test
# Expect: existing tests + 6 new = 550+ green.

# Sub-phase 2a gate (CLI still emits E_NOT_IMPLEMENTED_M2 — CORRECT for 2a):
dewebix analyze wrappers
# → {"error":{"code":"E_NOT_IMPLEMENTED_M2", ...}}
```

## Out of scope (do NOT do)

- Do NOT wire `src/commands/analyze.ts` (sub-phase 2c).
- Do NOT create `dossiers.ts` or `proxies.ts` (sub-phase 2b).
- Do NOT add a write-back step that updates `findings.data_json.level` after classification. The analyzer is a **pure function**; write-back is a deferred decision.
- Do NOT introduce a `'wrapper'` value in `EntityKind`. If you find yourself needing it, stop — entity resolution is by `file_id + name`.
- Do NOT add new dependencies.
- Do NOT touch `src/index/sql/0001-init.sql`, `src/util/hashing.ts`, `src/rules/wx-wrapper.ts`, `src/codemods/context.ts`, `src/codemods/wrapper.ts`.

## Dependencies & risks

- **Risk:** `WX-ID-DEF.data_json` does not contain the id literal — only `{webixContext, viewType}`. *Mitigation:* regex-scan the source file (looked up via `files.path`) for `id:\s*['"]([^'"]+)['"]`. Document this in the source.
- **Risk:** `CodemodContext.getWrapperLevelById` reads `findings.data_json.level` directly, which is not populated by the WX-WRAPPER visitor — so codemods that go through `CodemodContext` will get `'unknown'` until write-back is added. **This is a known follow-up concern, NOT a blocker for 2a.** Sub-phase 2c may add write-back; either way, 2a ships pure analyzer + tests green.
- **Dependency:** `better-sqlite3` types (`import type Database from 'better-sqlite3'`) — already installed (`@types/better-sqlite3` is in devDependencies).
- **Dependency:** `WxWrapperData` interface — imported from `src/rules/finding-schemas.js` (already exists; single source of truth).

## Files referenced

- `src/index/types.ts` — read-only reference for `FindingRecord` shape (entityId, rule, fileId, etc.).
- `src/index/sql/0001-init.sql` — copy schema into test `applySchema()`.
- `src/rules/finding-schemas.ts` — `WxWrapperData` (import).
- `src/codemods/context.ts` — read-only reference for CodemodContext patterns (do NOT modify).
- `src/rules/wx-wrapper.ts` — read-only reference for what `data_json.heuristics` contains.
- `docs/m3-analyzers-cli-wiring/phase-2a-wrappers-analyzer.md` — full plan with rationale.
- `docs/m3-analyzers-cli-wiring/spec.md` §D1, §2 — spec contract for the public API.

## Three commits, in order

1. `test(fixtures): L0/L1/L2 wrapper fixtures + orders-consumer reference` — 5 files under `tests/fixtures/corpus/app/wrappers/`.
2. `feat(analyzers): wrappers L0-L3 classifier (classifyOne / classifyAll)` — `src/analyzers/wrappers.ts`.
3. `test(analyzers): wrappers unit tests on corpus fixtures` — `tests/unit/analyzers/wrappers.test.ts`.