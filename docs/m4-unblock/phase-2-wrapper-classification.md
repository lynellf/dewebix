# Phase 2 — WX-WRAPPER Visitor + L-Classification Analyzer

## Goal

Implement `WX-WRAPPER` (the §6.2 wrapper-trap detector) and the `analyze wrappers` analyzer that classifies each wrapper L0–L3 from findings evidence. Unblocks `refactor wrapper`'s real L-gate.

## Scope

In:
- `src/rules/wx-wrapper.ts` (visitor)
- `src/analyzers/wrappers.ts` (L-classifier + blast-radius summary)
- 4 wrapper fixtures (L0/L1/L2/L3)
- L0→sealed, L1→instance-leak, L2→registry-leak, L3→data-entangle coverage

Out:
- other 13 visitors (Phase 3)
- codemod integration (Phase 4)
- M5 stretch readiness (Phase 5)

## Files to create

```
src/rules/wx-wrapper.ts
src/analyzers/wrappers.ts
tests/unit/rules/wx-wrapper.test.ts
tests/unit/analyzers/wrappers.test.ts
tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx
tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx
tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx
tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx
```

## Files to modify

```
src/rules/registry.ts        # register wxWrapper
```

## WX-WRAPPER visitor (heuristic)

Detect per spec §6.2 heuristics. Each fires independently → emits one finding; combination raises `confidence`:

| # | Heuristic | AST signal | Confidence |
|---|---|---|---|
| 1 | React effect + `webix.ui` bound to a ref / DOM node | `useEffect(() => { webix.ui(cfg, ref.current) }, [])` | high |
| 2 | Component matches `config.knownReactWrapperNames` (config-loaded) | name property in source | medium |
| 3 | Stores Webix instance in `useRef` and forwards via `useImperativeHandle` / callback prop | `useImperativeHandle(ref, () => ({...}))` | high |
| 4 | Calls `.destructor()` in cleanup; imports both Webix + React | imports & call to `view.destructor()` | medium |

`data_json` payload:
```json
{
  "componentName": "<Identifier>",
  "file": "<relpath>",
  "spanStart": 0,
  "spanEnd": 0,
  "heuristics": ["useEffect-webix-ui", "useImperativeHandle"]
}
```

## L-classification rules (`analyzers/wrappers.ts`)

Compute level from WX-WRAPPER + secondary evidence (WX-ID-REF, WX-UI-ROOT):

| Level | Test | Action |
|---|---|---|
| **unknown** | WX-WRAPPER absent | return `level: 'unknown'` |
| **L0 sealed** | WX-WRAPPER present; no WX-ID-REF hits for `$$("<this.id>")` outside the wrapper's own file | seal class |
| **L1 instance-leaky** | WX-WRAPPER present; component calls `useImperativeHandle` or stores Webix instance in a prop callback | instance leak |
| **L2 registry-leaky** | WX-WRAPPER present; `WX-ID-DEF` claim for an `id:` inside the wrapper AND a `WX-ID-REF` outside the wrapper's own file | registry leak |
| **L3 data-entangled** | WX-WRAPPER present; wrapper participates in a `sync`/`bind` chain or has a DataProcessor (deferred rules WX-DP, WX-SYNC, WX-BIND); Phase 2 returns `'unknown'` when those rules are absent | data-entangled — only triggers once Phase 3 ships the deferred rules |

**Insight:** L-classifier is evidence-driven, not heuristic-driven. Heuristics raise `confidence` on the finding; level comes from a separate decision table.

**Naming note:** the analyzer-side type is **`ClassifierLevel`** (not `WrapperLevel`) to avoid a name collision with the codemod-side `WrapperLevel` already exported by `src/codemods/wrapper.ts`. Both modules deal with the same string set (`'L0' | 'L1' | 'L2' | 'L3' | 'unknown'`), but the codemod layer keeps its existing `WrapperLevel` export for back-compat with `parseWrapperLevel` and the gating logic; the analyzer layer exposes `ClassifierLevel` as a fresh type. The two are interchangeable at the value level (identical string unions) but distinct at the TS-type level — `CodemodContext.getWrapperLevel(...)` returns a `WrapperClassification` whose `level` field is typed `ClassifierLevel`, while `parseWrapperLevel(...)` returns `WrapperLevel`; cross-module callers convert via a `ClassifierLevel`-compatible assignment.

Public API:
```ts
export type ClassifierLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'unknown';
export interface WrapperClassification {
  entityId: string;
  level: ClassifierLevel;
  blastRadius: string[];   // entity IDs that break if this changes
  hazards: string[];       // e.g. 'layout-parity'
  externalContract: { props: string[]; callbacks: string[] };
}
export function classifyAll(db): WrapperClassification[];
export function classifyOne(db, entityId): WrapperClassification | null;
```

## Fixtures

Each fixture is a small JSX file that the WX-WRAPPER visitor identifies, with appropriate secondary evidence to drive the L-level. Examples (final form determined during implementation):

```jsx
// sealed-wrapper.jsx (target: L0)
export function Sealed({ rows }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
```

```jsx
// registry-leaky-wrapper.jsx (target: L2) — registers an id, external file references via $$
import { $$ } from 'webix';
export function Leaky() {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'orders', container: ref.current, rows: [...] }), []);
  return <div ref={ref} />;
}
```

`$$('orders')` lives outside this file in a sibling fixture; the integration test pins both.

## Test plan

```ts
// tests/unit/rules/wx-wrapper.test.ts
- detects pattern 1 (useEffect + webix.ui + container: ref)
- detects pattern 4 (destructor in cleanup)
- emits one finding per wrapper component
- emits confidence 'high' when ≥2 heuristics fire
- findingId matches buildFindingId format

// tests/unit/analyzers/wrappers.test.ts
- returns 'unknown' for entity with no WX-WRAPPER finding
- returns 'L0' for sealed-wrapper fixture (in-memory DB)
- returns 'L2' for registry-leaky fixture + sibling $$('orders') reference
- returns 'L1' for instance-leaky fixture
- blastRadius is non-empty for L2 (sibling entity)
// integration: tests/integration/analyze-wrappers-lclass.test.ts
- end-to-end: sweep → analyze wrappers → L classifications match corpus
```

## Verification

```bash
npm test -- --grep wx-wrapper
npm test -- --grep analyzers/wrappers
npm test -- --grep analyze-wrappers-lclass
npm test
```

## Acceptance criteria

- [ ] `src/rules/wx-wrapper.ts` implemented with ≥3 unit tests.
- [ ] `src/analyzers/wrappers.ts` exposes `classifyOne` and `classifyAll` with documented return shapes.
- [ ] L0 fixture → L0; L1 → L1; L2 → L2; L3 → 'unknown' (no WX-DP/SYNC/BIND yet).
- [ ] L2 blast-radius summary contains at least one external entity.
- [ ] No regressions in `analyze wrappers` command (still wired through `E_NOT_IMPLEMENTED_M2`; integration test reaches the analyzer directly).

## Commit guidance

```
feat(rules): WX-WRAPPER visitor (useEffect/webix.ui/useImperativeHandle heuristics)
feat(analyzers): wrappers L0-L3 classifier with blast-radius
test(corpus): L0/L1/L2 wrapper fixtures
```
