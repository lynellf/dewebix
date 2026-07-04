# Implementation Plan — Phases 1–3 of `m4-unblock/`

This plan operationalizes the brief from the orchestrator: **rule visitor
implementations**, **M2 analyzer implementations**, and **analyze-command
wiring**, in that order. Phases 4 (CodemodContext) and 5 (M5 stretch) of the
existing `m4-unblock/plan.md` are **already substantially landed** (see §0) and
are out of scope for this document.

## 0. What I Found (current state vs. brief)

A full sweep of `src/` and `tests/` was performed before drafting this plan
to avoid duplicating landed work. Findings:

- **Already implemented (do NOT redo):**
  - **Phase 4 of `plan.md` — CodemodContext + refactor wiring.** `src/codemods/context.ts`
    exists with `getDossier`, `getWrapperLevel`, `getProxyTable`, `getBlastRadius`,
    `getEntitiesForFile`, `getFindingsForFile`, `getFindingsForRule`. Codemods
    (`scaffold.ts`, `ids.ts`, `proxy.ts`, `template.ts`, `wrapper.ts`, all 5
    helpers) accept optional `ctx`. `src/commands/refactor.ts` builds the
    context once per invocation via `resolveContext(cwd)`. Integration tests
    in `tests/integration/codemods-context.test.ts` exercise the wiring.
  - **`src/commands/sweep.ts` and CLI registration** — already wired
    (`src/bin/dewebix.ts` `dewebix sweep`). `tests/integration/sweep-end-to-end.test.ts`
    verifies walk → parse → rule visitors → DB write.
  - **M1 rule catalog (7 rules)**: `WX-IMPORT`, `WX-UI-ROOT`, `WX-VIEW`,
    `WX-ID-DEF`, `WX-ID-REF`, `WX-CSS-SELECTOR`, `WX-COLLECTION` — all in
    `src/rules/*.ts` (not in `stubs/`), each with `tests/unit/rules/wx-*.test.ts`.
  - **`src/util/hashing.ts`** — `buildFindingId` is the canonical helper
    (per `.okf/workflows/phase5-build-finding-id.md`); visitors must call it.

- **Stubbed (this plan's Phase 1 work):** 20 stub visitors at
  `src/rules/stubs/wx-*.ts`. Of these, **16 are M2** and are in scope; the
  remaining 4 (`WX-DP`, `WX-SYNC`, `WX-BIND` = M3, `WX-JET` = M4) are
  explicitly deferred per spec §3 and remain stubs.

  > **Brief count correction:** the orchestrator's brief says "21 rule visitor
  > stubs". Actual count is **20 stubs total (16 M2 + 3 M3 + 1 M4)**. The "21"
  > figure in spec §D2 double-counts the 5 already-implemented M1 visitors that
  > appear in Tranches B/C. Plan operates on **16 M2 stubs** (see §1).

- **Stubbed (this plan's Phase 2 work):** `src/commands/analyze.ts` still
  returns `E_NOT_IMPLEMENTED_M2` for `component`, `wrappers`, `proxies`,
  `blast-radius`, `layout`, `styles`, `graph`, `risk`. Only the spec scope
  (component, wrappers, proxies) gets real implementations in Phase 2; the
  others stay stubs (per spec §9 Q2 answer).

- **Missing files (this plan's Phase 2/3 work):**
  - `src/analyzers/wrappers.ts` — does not exist (only `src/analyzers/jet.ts`)
  - `src/analyzers/dossiers.ts` — does not exist
  - `src/analyzers/proxies.ts` — does not exist
  - `src/rules/finding-schemas.ts` — does not exist
  - `tests/fixtures/corpus/app/{wrappers,proxies}/*.jsx` — do not exist

- **API mismatch to flag:** `docs/m4-unblock/phase-1-rule-registry.md`
  describes a `Visitor.visit(parseResult, source, ctx)` signature. The
  **established code API** is `Rule.visitor(file: RuleFile, ctx: RuleContext)`
  (see `src/rules/types.ts`, `src/rules/run.ts`, `src/rules/registry.ts`,
  `src/rules/README.md`). New visitor implementations MUST follow the
  established API. The phase-1 doc's `Visitor` interface is illustrative
  only and should be treated as already-resolved by the existing types
  module.

- **Baseline tests:** 463 tests pass (`npm test`). No regressions
  introduced by Phases 1–3 is the gate.

## 1. Phase 1 — Implement the 16 M2 rule visitors

### Goal
Replace each stub in `src/rules/stubs/wx-*.ts` with a real implementation
following the established `Rule.visitor(file, ctx) → Finding[]` contract
and the `emitFinding(...)` helper in `src/rules/emit.ts`. Add a unit test
file per visitor (≥3 tests each, positive + negative + tricky). Update
`src/rules/registry.ts` to import from the new locations. Update
`tests/unit/rules/registry.test.ts` to assert M2 milestones flip from
`0.0.0` to `1.0.0` (rather than asserting "stub returns []").

### Scope (in)
- 16 visitor implementations moved from `src/rules/stubs/` to `src/rules/`
  (the existing convention).
- 16 unit test files in `tests/unit/rules/`.
- `src/rules/registry.ts` — change 16 imports.
- `tests/unit/rules/registry.test.ts` — flip M2 expectations.
- `src/rules/finding-schemas.ts` — new doc-only module describing
  `data_json` shape per rule (per spec §D2 + §9 Q4).

### Out (deferred)
- WX-DP, WX-SYNC, WX-BIND, WX-JET stubs (M3/M4; remain stubs).
- Analyzer code (Phase 2).
- Codemod/integration changes (Phase 4 already done; no new wiring).
- `src/rules/README.md` edits — keep the existing M2-stub table as the
  historical record.

### Files to create / move

```
src/rules/wx-event.ts                  # was src/rules/stubs/wx-event.ts
src/rules/wx-event-handler.ts          # was src/rules/stubs/wx-event-handler.ts
src/rules/wx-template.ts               # was src/rules/stubs/wx-template.ts
src/rules/wx-css-prop.ts               # was src/rules/stubs/wx-css-prop.ts
src/rules/wx-skin.ts                   # was src/rules/stubs/wx-skin.ts
src/rules/wx-html-helper.ts            # was src/rules/stubs/wx-html-helper.ts
src/rules/wx-locale.ts                 # was src/rules/stubs/wx-locale.ts
src/rules/wx-misc-global.ts            # was src/rules/stubs/wx-misc-global.ts
src/rules/wx-wrapper.ts                # was src/rules/stubs/wx-wrapper.ts
src/rules/wx-proxy-def.ts              # was src/rules/stubs/wx-proxy-def.ts
src/rules/wx-proxy-url.ts              # was src/rules/stubs/wx-proxy-url.ts
src/rules/wx-ajax.ts                   # was src/rules/stubs/wx-ajax.ts
src/rules/wx-proto.ts                  # was src/rules/stubs/wx-proto.ts
src/rules/wx-proto-use.ts              # was src/rules/stubs/wx-proto-use.ts
src/rules/wx-id-ref-member.ts          # was src/rules/stubs/wx-id-ref-member.ts
src/rules/wx-layout.ts                 # was src/rules/stubs/wx-layout.ts
src/rules/finding-schemas.ts           # NEW — data_json contract doc
tests/unit/rules/wx-event.test.ts             # NEW
tests/unit/rules/wx-event-handler.test.ts     # NEW
tests/unit/rules/wx-template.test.ts          # NEW
tests/unit/rules/wx-css-prop.test.ts          # NEW
tests/unit/rules/wx-skin.test.ts              # NEW
tests/unit/rules/wx-html-helper.test.ts       # NEW
tests/unit/rules/wx-locale.test.ts            # NEW
tests/unit/rules/wx-misc-global.test.ts       # NEW
tests/unit/rules/wx-wrapper.test.ts           # NEW
tests/unit/rules/wx-proxy-def.test.ts         # NEW
tests/unit/rules/wx-proxy-url.test.ts         # NEW
tests/unit/rules/wx-ajax.test.ts              # NEW
tests/unit/rules/wx-proto.test.ts             # NEW
tests/unit/rules/wx-proto-use.test.ts         # NEW
tests/unit/rules/wx-id-ref-member.test.ts     # NEW
tests/unit/rules/wx-layout.test.ts            # NEW
```

### Files to modify

```
src/rules/registry.ts             # change 16 import paths from './stubs/...' → './...'
tests/unit/rules/registry.test.ts # M2 milestones expect version '1.0.0', not '0.0.0'
```

### Visitor implementations — per-rule behaviour and `data_json` shape

Each rule MUST:

1. Use `@babel/traverse` over `ctx.ast` (the established pattern; see
   `src/rules/wx-import.ts`, `src/rules/wx-id-def.ts`).
2. Call `emitFinding({...})` from `./emit.js` (which delegates to
   `buildFindingId` — satisfies the `.okf/workflows/phase5-build-finding-id.md`
   constraint).
3. Emit `risk: 0` for visitors that don't compute risk yet (matches M1
   convention). Document in `finding-schemas.ts` where risk scoring is
   deferred.
4. Set `confidence` based on signal strength (`'high'` for unambiguous
   AST match; `'medium'` for context-inferred; `'low'` for regex fallback).
5. Use `source.slice(spanStart, spanEnd)` (or equivalent) to capture
   `transformBody` for `WX-PROXY-DEF` per spec §6.4.

Per-rule behavioural spec:

| Visitor | AST signal | `data_json` shape | Notes |
|---|---|---|---|
| `WX-PROXY-DEF` | `webix.proxy.<name> = { ... }` LHS; `$proxy: true` property; `webix.proto({...})` with proxy markers | `{ name, hasLoad, hasSave, hasResult, spanStart, spanEnd, transformBody? }` | `transformBody` is the verbatim source slice for `load`/`save`/`result` function expressions. |
| `WX-PROXY-URL` | String literals matching `"<prefix>-><rest>"` inside `url:`/`save:`/`load(`/`webix.ajax(` args. Built-in prefixes: `rest`, `json`, `post`, `binary`, `offline`, `custom`, `touch`, `cache`. | `{ prefix, target, context: 'url'\|'save'\|'load'\|'ajax' }` | Single regex pass with named capture groups. |
| `WX-AJAX` | `webix.ajax(...)` and `.get`/`.post`/`.put`/`.del` member verbs | `{ verb, url, sync: boolean }` | `sync` from `.sync()` chain or `webix.ajax.sync(...)`. |
| `WX-WRAPPER` | (1) `useEffect(() => webix.ui(cfg, ref.current), [])` (2) name in `config.knownReactWrapperNames` (3) `useImperativeHandle(...)` (4) `view.destructor()` in cleanup + Webix import | `{ componentName, file, spanStart, spanEnd, heuristics: string[] }` | Confidence raised to `'high'` when ≥2 heuristics fire. Analyzer-side L-classification lives in `analyzers/wrappers.ts` (Phase 2) and consumes the finding's `data_json`. |
| `WX-EVENT` | `on:` property assignments with object value, each method = handler name | `{ eventName, handlerName, spanStart, spanEnd }` | Walks nested objects; one finding per handler. |
| `WX-EVENT-HANDLER` | Body of functions assigned to `on.<name>` (depends on `WX-EVENT` scratch) | `{ eventName, calls: string[] }` | Records `calls` (identifier references inside the handler body) for blast-radius. |
| `WX-TEMPLATE` | `template: '<string with {#field#} placeholders>'` properties | `{ templateBody, fields: string[] }` | Regex extraction of `{#name#}` placeholders. |
| `WX-LAYOUT` | `rows`/`cols`/`cells`/`body` properties whose value is an array | `{ layoutType: 'rows'\|'cols'\|'cells'\|'body', childCount: number, spanStart, spanEnd }` | Recurse one level for the immediate children only. |
| `WX-CSS-PROP` | `css: 'webix_*'` values inside view configs | `{ skinName, context: 'inline'\|'config' }` |  |
| `WX-SKIN` | `webix.skin.set('name')` calls; `css:` property values that are skin constants | `{ skinName, kind: 'api'\|'css-prop' }` |  |
| `WX-HTML-HELPER` | `webix.html.<method>(...)` calls (e.g. `.add`, `.remove`, `.getText`) | `{ method, args: string[] }` |  |
| `WX-LOCALE` | `webix.i18n.setLocale(...)` and `webix.Date.<localeMethod>(...)` calls | `{ method, locale?: string }` |  |
| `WX-MISC-GLOBAL` | `webix.plugin(...)`, `webix.ready(...)`, `webix.confirm(...)`, `webix.alert(...)`, `webix.message(...)` (catch-all) | `{ method, spanStart, spanEnd }` |  |
| `WX-PROTO` | `webix.proto({...})`, `webix.protoUI({...})` call expressions | `{ name, spanStart, spanEnd }` | Extracts `$name` or derived name from the config. |
| `WX-PROTO-USE` | `view: '<protoName>'` where the proto name is referenced elsewhere (depends on `WX-PROTO` scratch) | `{ protoName, usageSpan }` |  |
| `WX-ID-REF-MEMBER` | Member chains on `$$('x')` beyond method calls (`$$('x').$view`, `$$('x').config`, ...) | `{ idRef, members: string[] }` | Auxiliary: builds on `WX-ID-REF` findings stored in `ctx.scratch`. |

### `src/rules/finding-schemas.ts` content

```ts
/**
 * data_json shape contract per rule.
 *
 * Each rule emits `Finding.data` (rule-specific). The DB stores it as JSON
 * in `findings.data_json`. This module is the single source of truth for
 * what each rule's data looks like — analyzers read this to deserialize.
 *
 * Pattern: a const per rule ID mapping rule → TS interface. Use the
 * interface at the rule's emit site and the analyzer's read site.
 */

export interface WxProxyDefData { name: string; hasLoad: boolean; hasSave: boolean; hasResult: boolean; spanStart: number; spanEnd: number; transformBody?: string; }
export interface WxProxyUrlData { prefix: string; target: string; context: 'url' | 'save' | 'load' | 'ajax'; }
// ... (one per rule; abbreviated here)

export const RULE_DATA_SHAPES = {
  'WX-PROXY-DEF': 'WxProxyDefData',
  'WX-PROXY-URL': 'WxProxyUrlData',
  // ...
} as const;
```

This is **documentation + types**, not runtime validation. Runtime type
checks live with each visitor's unit tests (asserting `data` shape).

### Registry test update

`tests/unit/rules/registry.test.ts` currently asserts:

```ts
expect(rule.milestone).toBe('M2');
expect(rule.version).toBe('0.0.0');
expect(rule.visitor({ filePath: 'x.js', source: '' }, { filePath: 'x.js' })).toHaveLength(0);
```

After Phase 1, flip to:

```ts
expect(rule.milestone).toBe('M2');
expect(rule.version).toMatch(/^\d+\.\d+\.[1-9]\d*$/); // ≥ 0.1.0
// "always returns []" assertion drops for M2 rules.
```

For the "all 20 stubs return []" assertion, restrict to M3+M4 stubs (4
total) and remove M2 from that loop. Keep M3 (3 stubs) + M4 (1 stub) =
4 stubs that still return `[]`.

### Verification (per visitor, run incrementally)

```bash
# After each visitor lands:
npm test -- --grep wx-<rule-id>
# e.g.
npm test -- --grep wx-wrapper

# After all 16 visitors land:
npm test -- --grep rules
npm test                          # full regression — must stay at 463+ passes
```

### Acceptance criteria

- [ ] 16 M2 stubs replaced with full implementations; each has a
      `tests/unit/rules/wx-<id>.test.ts` with ≥3 tests.
- [ ] Every emitted `Finding.findingId` matches
      `^WX-<rule>:<relpath>:[a-f0-9]{8}$` (asserted in tests).
- [ ] `WX-PROXY-DEF` captures `transformBody` verbatim via `source.slice`.
- [ ] `tests/unit/rules/registry.test.ts` passes with M2 milestone flipped
      to `1.0.0`.
- [ ] All 463+ existing tests still green.

### Commit guidance

Per visitor, or in 4 logical groups (one per commit to ease review):

```
feat(rules): WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX (Phase 1 / proxy tier)
feat(rules): WX-WRAPPER + WX-EVENT, WX-EVENT-HANDLER (Phase 1 / wrapper+event tier)
feat(rules): WX-TEMPLATE, WX-CSS-PROP, WX-SKIN, WX-HTML-HELPER,
              WX-LOCALE, WX-MISC-GLOBAL (Phase 1 / misc tier)
feat(rules): WX-LAYOUT, WX-PROTO, WX-PROTO-USE, WX-ID-REF-MEMBER
              (Phase 1 / layout+proto tier)
feat(rules): finding-schemas module — data_json contract doc
test(rules): registry milestone flip — M2 visitors no longer stubs
```

## 2. Phase 2 — Implement the three M2 analyzers + analyze-command wiring

### Goal
Create `src/analyzers/{wrappers,dossiers,proxies}.ts` and wire
`analyze component`, `analyze wrappers`, `analyze proxies` to read from the
SQLite index (populated by `sweep` after Phase 1 lands). The other 5
analyze subcommands (`blast-radius`, `layout`, `styles`, `graph`, `risk`)
remain on `E_NOT_IMPLEMENTED_M2` (spec §9 Q2).

### Scope (in)
- `src/analyzers/wrappers.ts` — L0–L3 classifier (`classifyOne`, `classifyAll`).
- `src/analyzers/dossiers.ts` — entity dossier builder (spec §8.1).
- `src/analyzers/proxies.ts` — endpoint table builder + verbatim
  transform-body reproduction (spec §6.4).
- `src/commands/analyze.ts` — flip `component`/`wrappers`/`proxies` bodies.
- 3 unit test files + 3 integration test files.
- 4 L0/L1/L2 wrapper fixtures + 1 proxy fixture.

### Out
- `blast-radius`, `layout`, `styles`, `graph`, `risk` analyzers (deferred).
- M3 / M4 stub rules.
- `analyze wrapper L3` data-entangled support (deferred until WX-DP/SYNC/BIND
  land; classifier returns `'unknown'` for L3 when those rules are absent —
  matches the phase-2 doc's "L3 returns 'unknown' until those ship" rule).

### Files to create

```
src/analyzers/wrappers.ts                     # NEW
src/analyzers/dossiers.ts                     # NEW
src/analyzers/proxies.ts                      # NEW
tests/unit/analyzers/wrappers.test.ts         # NEW
tests/unit/analyzers/dossiers.test.ts         # NEW
tests/unit/analyzers/proxies.test.ts          # NEW
tests/integration/analyze-wrappers-lclass.test.ts     # NEW
tests/integration/analyze-component-dossier.test.ts   # NEW
tests/integration/analyze-proxies-verbatim.test.ts    # NEW
tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx         # NEW
tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx # NEW
tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx # NEW
tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx # NEW
tests/fixtures/corpus/app/proxies/custom-proxy.js             # NEW
```

### Files to modify

```
src/commands/analyze.ts        # wire component/wrappers/proxies bodies
```

### Analyzer API surface

#### `src/analyzers/wrappers.ts`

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

**L-classification decision table** (evidence-driven; from phase-2 doc):

| Level | Required evidence |
|---|---|
| `unknown` | No `WX-WRAPPER` finding for the entity. |
| `L0 sealed` | `WX-WRAPPER` present; no `WX-ID-REF` hits for `$$('<this.id>')` outside the wrapper's own file. |
| `L1 instance-leaky` | `WX-WRAPPER` present AND `useImperativeHandle` heuristic fired. |
| `L2 registry-leaky` | `WX-WRAPPER` present AND a `WX-ID-DEF` for an `id:` inside the wrapper AND a `WX-ID-REF` outside the wrapper's file. |
| `L3 data-entangled` | Requires `WX-DP`/`WX-SYNC`/`WX-BIND` findings (not yet shipped). Phase 2 returns `'unknown'` when absent. |

> Naming note: the analyzer exposes `ClassifierLevel` (avoids collision
> with `WrapperLevel` in `src/codemods/wrapper.ts`). The two are
> structurally identical strings; `CodemodContext.getWrapperLevel` already
> reads from the same `findings.data_json` and is the integration point.
> No codemod-side changes needed in Phase 2 (Phase 4 wiring already
> handles the conversion at the boundary).

#### `src/analyzers/dossiers.ts`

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

> **Shape divergence:** `CodemodContext.getDossier` (already in place)
> returns a simpler `EntityDossier` shape (idDefs, idRefs, findings,
> referencedBy). Phase 2 introduces the **spec §8.1** shape. Decision:
> **add a new `buildDossier` export** in `analyzers/dossiers.ts` that
> returns the spec shape; do not mutate `CodemodContext.getDossier` in
> Phase 2 (the existing shape is consumed by the codemods/tests). Phase 4
> already used the simpler shape; this is additive. Document the two
> shapes in a header comment on `dossiers.ts`.

Implementation strategy:

1. Resolve `entityId` → `entities` row → `file_id` → `files` row.
2. Query all `findings` where `entity_id = ?` OR `file_id = ?`.
3. Query relations where `src_entity = ?` OR `dst_entity = ?`.
4. If `WX-WRAPPER` finding present, call `classifyOne(db, entityId)`.
5. Assemble `EntityDossier`.

#### `src/analyzers/proxies.ts`

```ts
export interface ProxyEndpoint {
  operation: 'load' | 'save' | 'result' | string;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  transformBody: string | null;  // verbatim source slice from WX-PROXY-DEF data_json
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

`WX-PROXY-DEF` (Phase 1) captures `source.slice(spanStart, spanEnd)` into
`findings.data_json.transformBody`. `buildEndpointTable` reads
`findings.data_json`, deserializes, and re-emits unchanged. No regex
re-parsing. The byte-exact reproduction guarantee is met as long as:

- `WX-PROXY-DEF` stores the slice at emit time (Phase 1 responsibility).
- `proxies.ts` reads `data_json` and passes `transformBody` through
  without modification.

### `src/commands/analyze.ts` wiring

For each of `component`, `wrappers`, `proxies`:

1. Open the index DB at `.dewebix/index.db` (use `openStore` from
   `src/index/store.js`).
2. Resolve entity ref / proxy name from CLI args.
3. Call the corresponding `buildDossier` / `classifyAll` / `buildEndpointTable`.
4. Print result as JSON to stdout (or table on TTY, matching existing
   `--format` convention).
5. On DB-open failure (no index yet), print
   `{ error: { code: 'E_NO_INDEX', message: 'Run `dewebix sweep` first' } }`
   to stderr and exit 5.
6. On entity-not-found, print
   `{ error: { code: 'E_NOT_FOUND', message: 'entity ... not in index' } }`
   and exit 6.

For `wrappers`, add `--format json|table` flag (default `table`); for
`component`, accept `[entity]` arg; for `proxies`, accept `[name]` arg
(no-arg = list all).

Keep the existing `analyze jet` body untouched.

### Fixture content (sketches — final form during implementation)

```jsx
// tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx (target: L0)
export function Sealed({ rows }) {
  const ref = useRef(null);
  useEffect(() => webix.ui({ rows, container: ref.current }), [rows]);
  return <div ref={ref} />;
}
```

```jsx
// tests/fixtures/corpus/app/wrappers/instance-leaky-wrapper.jsx (target: L1)
import { useImperativeHandle, forwardRef } from 'react';
export const Leaky = forwardRef(({ rows }, ref) => {
  const inner = useRef(null);
  useEffect(() => webix.ui({ rows, container: inner.current }), []);
  useImperativeHandle(ref, () => inner.current);  // L1 trigger
  return <div ref={inner} />;
});
```

```jsx
// tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx (target: L2)
import { $$ } from 'webix';
export function Leaky() {
  const ref = useRef(null);
  useEffect(() => webix.ui({ id: 'orders', container: ref.current, rows: [...] }), []);
  return <div ref={ref} />;
}
// external fixture references via $$('orders'):
// tests/fixtures/corpus/app/wrappers/orders-consumer.jsx
//   import { $$ } from 'webix';
//   export const view = $$('orders').getValues();
```

```jsx
// tests/fixtures/corpus/app/wrappers/data-entangled-wrapper.jsx (target: L3 in spec, 'unknown' in Phase 2)
// Same as L2 fixture structurally; classifier returns 'unknown' until WX-DP lands.
```

```js
// tests/fixtures/corpus/app/proxies/custom-proxy.js
webix.proxy.cachedRest = {
  $proxy: true,
  load(view, params) {
    return webix.ajax().headers({'X-User': USER_ID}).get('/api/v1/' + params.path);
  },
  result(data) {
    return data.items.map(it => ({ id: it.id, label: it.title }));
  }
};
```

### Verification

```bash
# Per-analyzer:
npm test -- --grep analyzers/wrappers
npm test -- --grep analyzers/dossiers
npm test -- --grep analyzers/proxies

# Integration:
npm test -- --grep analyze-wrappers-lclass
npm test -- --grep analyze-component-dossier
npm test -- --grep analyze-proxies-verbatim

# Combined regression:
npm test
```

### Acceptance criteria

- [ ] `classifyOne` returns `'L0'` for `sealed-wrapper.jsx` fixture.
- [ ] `classifyOne` returns `'L1'` for `instance-leaky-wrapper.jsx`.
- [ ] `classifyOne` returns `'L2'` for `registry-leaky-wrapper.jsx` +
      sibling `$$('orders')` reference.
- [ ] `classifyOne` returns `'unknown'` for `data-entangled-wrapper.jsx`
      (no WX-DP evidence).
- [ ] `buildDossier` returns the §8.1 shape; throws `null` on unknown
      entity.
- [ ] `buildEndpointTable('cachedRest')` returns endpoints where
      `transformBody === original source slice`.
- [ ] `analyze wrappers` and `analyze proxies` no longer return
      `E_NOT_IMPLEMENTED_M2`.
- [ ] `analyze component <entity>` works against the corpus fixture.
- [ ] All other analyze subcommands still emit `E_NOT_IMPLEMENTED_M2`
      (intentional; out of scope).

### Commit guidance

```
feat(analyzers): wrappers L0-L3 classifier + classifyOne/classifyAll
feat(analyzers): entity dossier builder (spec §8.1 shape)
feat(analyzers): proxy endpoint table builder + verbatim transform body
test(corpus): L0/L1/L2/L3 wrapper fixtures + orders-consumer reference
test(corpus): cachedRest proxy fixture
feat(commands): wire analyze component / wrappers / proxies to real impls
```

## 3. Phase 3 — Integration wiring (visitors ↔ analyzers ↔ analyze CLI)

### Goal
Verify the **full pipeline** end-to-end: `sweep` (already wired) populates
findings from the 16 Phase-1 visitors into the SQLite index; `analyze *`
(Phase 2) reads those findings to produce L-classifications, dossiers, and
proxy tables; the analyze CLI bodies (Phase 2) hand JSON to stdout in a
shape that `refactor` already accepts (round-trip).

### Scope (in)
- Sweep integration: ensure all 16 new M2 visitors emit and write to DB
  (verify by extending `tests/integration/sweep-end-to-end.test.ts`).
- Entity linking: ensure findings with `entityId` (string from rules) get
  connected to the `entities` table or default to `entity_id = NULL`
  (current sweep behavior — see `src/commands/sweep.ts` `findingToInsert`
  comment).
- `finding-schemas.ts` alignment: confirm Phase 2 analyzers read the
  exact `data_json` shape that Phase 1 visitors write. (Document in a
  shared comment header on `finding-schemas.ts`.)
- CLI exit-code contract (E_NO_INDEX, E_NOT_FOUND codes from Phase 2).
- One integration test: `sweep → analyze wrappers → refactor wrapper` round-trip
  on the corpus fixture.

### Out
- Async streaming walker / worker pool integration (M6 work; `cache-aware.ts`
  already comments this).
- Ledger round-trip / SARIF reporter / file-risk rollup (deferred M3).
- Watch / parity / jet / layout-skeleton index-aware wiring (Phase 5 of
  `plan.md`, already substantially landed — out of scope).

### Files to create

```
tests/integration/sweep-to-analyze-roundtrip.test.ts   # NEW — full pipeline
```

### Files to modify

```
tests/integration/sweep-end-to-end.test.ts        # add M2-finding assertions
src/rules/finding-schemas.ts                      # add header comment aligning with Phase 2 analyzers
src/commands/analyze.ts                           # (already wired in Phase 2; ensure exit codes documented)
```

### Sweep integration verification

`src/commands/sweep.ts` already iterates `allRules()` via
`runRulesOnFile(...)` for each parsed file. After Phase 1 lands, this
picks up the 16 M2 visitors automatically. Confirm by:

1. Extending `tests/integration/sweep-end-to-end.test.ts` to write a
   fixture containing `webix.proxy.foo = { $proxy: true, load(view, params) { return params; } }`,
   running `runSweep`, then asserting the DB has rows where
   `rule = 'WX-PROXY-DEF'`.
2. Adding a similar fixture for `WX-WRAPPER` (a `useEffect(() =>
   webix.ui(cfg, ref.current))` snippet) and asserting the rule fires.

### Round-trip integration test sketch

```ts
// tests/integration/sweep-to-analyze-roundtrip.test.ts
- seed tmp repo with L2 wrapper fixture + $$('orders') consumer
- runSweep → expect WX-WRAPPER + WX-ID-DEF + WX-ID-REF findings in DB
- analyze wrappers → expect L2 with non-empty blastRadius
- generateProxyModule with ctx → expect endpoint derivation
- (no `--force` on L2) → refused with reason containing 'L2'
```

### Verification

```bash
# Integration sweep extensions:
npm test -- --grep sweep-end-to-end

# Round-trip:
npm test -- --grep sweep-to-analyze

# Full regression:
npm test
```

### Acceptance criteria

- [ ] `runSweep` writes findings for at least the 4 spec-priority
      visitors (`WX-PROXY-DEF`, `WX-PROXY-URL`, `WX-AJAX`, `WX-WRAPPER`).
- [ ] `analyze wrappers` against a swept fixture returns L0/L1/L2 as
      expected (matches Phase 2 unit tests on the same fixtures).
- [ ] Round-trip test (`sweep → analyze wrappers → refactor wrapper`)
      completes without `E_INTERNAL`; refusal path produces
      `E_GATING` + exit 2.
- [ ] `npm test` green at 463 + (Phase 1: ~16×3 = 48 new rule tests)
      + (Phase 2: ~3 unit + 3 integration = 6 new tests) +
      (Phase 3: 1 new round-trip test) = ~518 tests total, all passing.

### Commit guidance

```
test(sweep): extend sweep-end-to-end to assert M2 visitor writes
test(integration): sweep-to-analyze round-trip on corpus fixture
docs(rules): finding-schemas header — align Phase 1 + Phase 2 contracts
```

## 4. Cross-phase conventions and constraints

- **No DB schema migrations.** `src/index/sql/0001-init.sql` is sufficient
  (verified in spec §0). Visitors write to existing `findings` table;
  analyzers read it.
- **`@babel/parser` plugin encoding** stays as
  `['decorators', { decoratorsBeforeExport: false }]` per
  `.okf/pitfalls/decorators-plugin-encoding.md`.
- **`buildFindingId`** is the only finding-ID computation; do not
  duplicate hashing logic (per `.okf/workflows/phase5-build-finding-id.md`).
- **CSS cache findings** carry-forward must not regress (per
  `.okf/workflows/phase5-css-cache-findings.md`); wrap visitor writes in
  the same try/finally as cache writes in `src/commands/sweep.ts`.
- **No changes to `src/codemods/{manifest,gating,recast-print}.ts`** or
  `src/codemods/context.ts` (Phase 4 already landed).
- **No changes to `src/commands/{refactor,sweep,watch,parity,init,plan,
  mark,status,todos,verify,brief,explain,help-json}.ts`** beyond what
  Phase 2 requires in `analyze.ts`.
- **M3 / M4 stubs (`WX-DP`, `WX-SYNC`, `WX-BIND`, `WX-JET`) remain
  stubs** — registry test still asserts they return `[]` for any input.
- **Visitor data_json contract** lives in `src/rules/finding-schemas.ts`;
  both rule writers and analyzer readers reference it.

## 5. Open concerns / known gaps

1. **Brief says "21 stubs" but registry has 20 stubs** (16 M2 + 3 M3 + 1
   M4). The 21 figure from spec §D2 double-counts 5 already-implemented M1
   visitors. Plan operates on **16 M2 stubs** (M3/M4 remain stubs per
   spec §3). This is recorded in §0 above and flagged here for the
   orchestrator's awareness.

2. **`phase-1-rule-registry.md` visitor signature is stale.** It describes
   `Visitor.visit(parseResult, source, ctx)` but the **established API** is
   `Rule.visitor(file, ctx)`. Phase 1 implementations MUST follow the
   established API. The phase-1 doc should be considered illustrative for
   intent only; for execution, follow `src/rules/types.ts`,
   `src/rules/wx-import.ts`, and `src/rules/wx-id-def.ts` as the
   reference patterns.

3. **`phase-3-full-rule-catalog.md` count audit is off.** It says "13
   Phase 3 visitors" but lists 5 already-implemented M1 rules (WX-ID-DEF,
   WX-ID-REF, WX-CSS-SELECTOR, WX-UI-ROOT, WX-VIEW). Actual new visitors
   in scope for Phase 1 are **16 (all M2 stubs)**. This is documented in
   §1.

4. **`CodemodContext.getDossier` shape differs from spec §8.1.** The
   existing `getDossier` returns a simpler shape (idDefs, idRefs, etc.).
   Phase 2's new `buildDossier` returns the spec shape. Both coexist;
   the codemods already use the simpler shape. Future cleanup (Phase 4
   unblock) may consolidate — out of scope here.

5. **L3 detection requires rules not yet shipped.** Phase 2 returns
   `'unknown'` for L3 candidates until `WX-DP`, `WX-SYNC`, `WX-BIND`
   land (M3). This is the **documented** Phase 2 behavior, not a gap.

6. **No external research required.** All work uses existing in-repo
   APIs and patterns. No library documentation lookup needed.

## 6. Per-phase verification ladder (final)

```bash
# Phase 1 (after 16 visitors land)
npm test -- --grep rules

# Phase 2 (after 3 analyzers + analyze wiring land)
npm test -- --grep analyzers
npm test -- --grep analyze-wrappers-lclass
npm test -- --grep analyze-component-dossier
npm test -- --grep analyze-proxies-verbatim

# Phase 3 (after round-trip test lands)
npm test -- --grep sweep-to-analyze
npm test                        # full regression — must be green
```

## 7. Exit conditions (Phases 1–3)

- All 16 M2 visitors implemented + tested (≥3 tests each).
- All three M2 analyzers implemented + tested (≥1 positive + ≥1 negative
  per analyzer).
- `analyze component <entity>` returns a non-empty dossier.
- `analyze wrappers` returns L-classification matching the corpus
  fixtures (L0/L1/L2 verified; L3 = `'unknown'` until M3).
- `analyze proxies <name>` returns endpoints with verbatim
  `transformBody`.
- Round-trip integration test green.
- All 463 existing tests still pass (no regressions).