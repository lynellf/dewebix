# Phase 5 — Rule Visitors

**Goal:** Implement the 7 M1 rules from `spec.md` §3.2 as independent, unit-testable visitors over the AST and the CSS scanner output. Add the 19 deferred rules as `StubRule` entries (in the registry, no findings) so the rule catalog is authoritative from day one.

## Scope

In:

- `src/rules/registry.ts` — registry of all 26 §6.1 rules. Each rule: `{ id, version, milestone, detect(file, ctx): Finding[] }`. Stub rules have `detect` that returns `[]` and a `milestone: 'M2' | 'M3' | 'M4'` tag so accidental early activation shows up in code search.
- `src/rules/types.ts` — `Rule`, `Finding`, `RuleContext` types. Finding shape matches spec §9.2.
- `src/rules/emit.ts` — helpers to build `Finding` objects with stable IDs from `util/hashing`.
- The 7 M1 rules (one module per rule, all exporting a single `Rule`):
  - `src/rules/wx-import.ts`
  - `src/rules/wx-ui-root.ts`
  - `src/rules/wx-view.ts`
  - `src/rules/wx-id-def.ts`
  - `src/rules/wx-id-ref.ts`
  - `src/rules/wx-css-selector.ts`
  - `src/rules/wx-collection.ts`
- Stubs for the remaining 19 rule IDs (each as a 5-line file: `export const WX_FOO: Rule = { id: 'WX-FOO', milestone: 'M2', detect() { return [] } }`).
- `src/rules/README.md` listing each of the 26 rules with `milestone` + one-line description.
- Pipeline glue: `src/scanners/cache-aware.ts` (Phase 4) gets a `runRules(file, ast, ctx): Finding[]` step inserted; findings are written to the index via `src/index/repo.ts`.

## Acceptance criteria

- [ ] Each of the 7 M1 rules has at least 3 unit tests (positive, negative, tricky case).
- [ ] `WX-ID-REF` correctly captures `.getValues()` / `.show()` member accesses as part of `entity.data.members` (consumed-API table seed for M2).
- [ ] `WX-UI-ROOT` handles spread/computed configs by emitting a finding + a `DYNAMIC_CONFIG` warning (per spec §16).
- [ ] Stub rules exist for all 19 deferred rule IDs; `grep -r "milestone: 'M2'" src/rules/` returns expected count.
- [ ] Stable-id hash for the same finding is identical across runs.
- [ ] All 7 rules emit findings with `risk: 0` in M1 (risk model is M2).
- [ ] After `dewebix sweep` runs in M1, every finding row in the index has a populated `finding_id` that survives file edits (line-shift invariant per §9.4).
- [ ] `wx-css-selector.ts` correctly consumes the findings-stream from `css-scanner.ts` — no separate AST walk is needed.

## Verification

```bash
npm test -- --grep rules
```

Integration (in Phase 7): recall audit will check the combined output of all 7 rules against a grep-generated ground truth. For Phase 5 verification, this commit-step just needs each rule's unit tests to be green.

## Tasks

### Task 5.1 — Rule registry + types

**Description:** Define the registry shape; import all 26 rules. Render a `src/rules/README.md` programmatically (or hand-write it).

**Acceptance:**
- [ ] `registry.allRules.length === 26`.
- [ ] Each rule has a unique `id`.
- [ ] Registry exposes `rules.forMilestone('M1')` returning 7 rules.

**Files touched:** `src/rules/registry.ts`, `src/rules/types.ts`, `src/rules/README.md`.

### Task 5.2 — Stubs for 19 deferred rules

**Description:** Tiny stubs covering: WX-PROTO, WX-PROTO-USE, WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX, WX-DP, WX-SYNC, WX-BIND, WX-EVENT, WX-TEMPLATE, WX-CSS-PROP, WX-SKIN, WX-HTML-HELPER, WX-LOCALE, WX-WRAPPER, WX-JET, WX-LAYOUT, WX-MISC-GLOBAL, (and one to come) — total 19.

**Acceptance:**
- [ ] Each stub in `src/rules/wx-foo.ts`.
- [ ] Each stub has `milestone: 'M2'|'M3'|'M4'`.
- [ ] `grep -l "milestone:" src/rules/` returns 26 files.

**Files touched:** `src/rules/wx-proto.ts`, `src/rules/wx-proxy-def.ts`, …, all the rest.

### Task 5.3 — WX-IMPORT

**Description:** Detect `import … 'webix'`, `require('webix')`, `<script src="…/webix.js">` (latter via plain regex on HTML if HTML scan is on; M1 only does JS). Classify `entry: 'module' | 'commonjs' | 'global'`.

**Acceptance:**
- [ ] Test: ESM `import webix from 'webix'` emits `WX-IMPORT` with `entry: 'module'`.
- [ ] Test: `const webix = require('webix')` emits `entry: 'commonjs'`.
- [ ] Test: reference to `window.webix` without import in source emits `entry: 'global'` (deferred to Phase 5 stub actually, OR — TBD this; let probe handle it for M1).

**Files touched:** `src/rules/wx-import.ts`, `tests/unit/rules/wx-import.test.ts`.

### Task 5.4 — WX-UI-ROOT

**Description:** Detect `webix.ui(...)` calls. Capture the full config object AST if it's an inline literal; emit `DYNAMIC_CONFIG` warning when computed.

**Acceptance:**
- [ ] Test: `webix.ui({ view: 'datatable', ... })` emits `WX-UI-ROOT`.
- [ ] Test: `webix.ui(makeConfig())` emits finding + warning with `confidence: "low"` and `data.partial: true`.

**Files touched:** `src/rules/wx-ui-root.ts`, `tests/unit/rules/wx-ui-root.test.ts`.

### Task 5.5 — WX-VIEW

**Description:** Detect every `view: "<type>"` in object expressions. Capture parent chain (the enclosing config object).

**Acceptance:**
- [ ] Test: nested `rows: [{ view: 'button', ... }, { view: 'list', ... }]` emits two `WX-VIEW` findings.
- [ ] Test: `view: dynamicVar` emits finding with `confidence: "low"`.

**Files touched:** `src/rules/wx-view.ts`, `tests/unit/rules/wx-view.test.ts`.

### Task 5.6 — WX-ID-DEF

**Description:** Detect `id: "..."` literals inside webix configs. Record `entity.kind = 'widget_id'`.

**Acceptance:**
- [ ] Test: `id: 'ordersGrid'` in a view config emits a `WX-ID-DEF` finding + inserts a `widget_id` entity.

**Files touched:** `src/rules/wx-id-def.ts`, `tests/unit/rules/wx-id-def.test.ts`.

### Task 5.7 — WX-ID-REF

**Description:** Detect `$$("x")`, `webix.$$("x")`, dynamic `$$(expr)`. For each, find the member-access chain that follows and capture into `data.members` (this is the consumed-API table seed for M2 blast-radius).

**Acceptance:**
- [ ] Test: `$$('ordersGrid').getValues()` emits finding with `data.members: ['getValues']`.
- [ ] Test: `$$(varName)` emits finding with `data.dynamic: true` + `confidence: "low"`.
- [ ] Test: `window.$$('x')` is captured when `webixGlobals` includes `$$`.

**Files touched:** `src/rules/wx-id-ref.ts`, `tests/unit/rules/wx-id-ref.test.ts`.

### Task 5.8 — WX-CSS-SELECTOR

**Description:** Consume the findings-stream from `src/scanners/css-scanner.ts` (Phase 4) and emit `WX-CSS-SELECTOR` findings. Handles nested selectors and media queries (basic).

**Acceptance:**
- [ ] Test: `.webix_hcell { color: red; }` emits `WX-CSS-SELECTOR` with the selector and the file.

**Files touched:** `src/rules/wx-css-selector.ts`, `tests/unit/rules/wx-css-selector.test.ts`.

### Task 5.9 — WX-COLLECTION

**Description:** Detect `new webix.DataCollection(...)` and `new webix.TreeCollection(...)`. Capture init args and link to host variable where binding sites exist (via simple assignment chain tracking).

**Acceptance:**
- [ ] Test: `const orders = new webix.DataCollection({ url: '/api/orders' });` emits `WX-COLLECTION` finding + a `collection` entity.

**Files touched:** `src/rules/wx-collection.ts`, `tests/unit/rules/wx-collection.test.ts`.

### Task 5.10 — Pipeline glue

**Description:** `src/scanners/cache-aware.ts` runs rules after parse; writes findings to the index. Add `src/commands/_pending-pipeline.ts` (not a real command yet) that wires this for direct invocation from tests.

**Acceptance:**
- [ ] Running the orchestrator over a fixture inserts findings + entities into the SQLite store with proper `finding_id` and `entity_id` allocations.

**Files touched:** `src/scanners/cache-aware.ts`, `src/index/repo.ts`, `tests/integration/pipeline.test.ts`.

## Checkpoint (post-Phase-5)

- [ ] All 7 M1 rules have passing unit tests.
- [ ] All 19 stub rules in registry.
- [ ] `npm test --grep rules` green.
- [ ] Pipeline integration test green.
- [ ] SQLite index correctly holds findings + entities after a smoke run.

## Commit guidance

- Commit 1: `feat(rules): registry + RuleContext types + Finding`.
- Commit 2: `chore(rules): stubs for 19 deferred §6.1 rules`.
- Commit 3: `feat(rules): WX-IMPORT + tests`.
- Commit 4: `feat(rules): WX-UI-ROOT + dynamic-config warning + tests`.
- Commit 5: `feat(rules): WX-VIEW with parent chain + tests`.
- Commit 6: `feat(rules): WX-ID-DEF + entity emission + tests`.
- Commit 7: `feat(rules): WX-ID-REF + consumed-API table seed + tests`.
- Commit 8: `feat(rules): WX-CSS-SELECTOR (consume css-scanner findings) + tests`.
- Commit 9: `feat(rules): WX-COLLECTION + tests`.
- Commit 10: `feat(pipeline): wire scanner → rules → index`.
