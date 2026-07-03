# Phase 5 (M1-finish) — Rule Visitors

**Goal:** Implement the rule registry abstraction and the **seven** M1 rule visitors from `archive/dewebix-m1/spec.md` §3.2. Stubs for the **20** deferred rules exist in the registry but emit zero findings (we will not silently delete rule IDs agents might already be querying).

**Rule-ID accounting (must reconcile with §6.1, M2, M3, M4):** spec §6.1 enumerates **25** rule IDs. M2 adds **2 auxiliary** rules (`WX-ID-REF-MEMBER` extends `WX-ID-REF`; `WX-EVENT-HANDLER` extends `WX-EVENT`) to support the blast-radius member chain and event-scope analysis. That gives **27** rule IDs total. Of these, 7 are implemented in M1 (this phase) and the remaining **20** are stubbed here and superseded by their full implementations in later milestones (see placeholder/supersedes table below).

**Reuses:** `docs/archive/dewebix-m1/phase-5-rule-visitors.md` is the canonical work breakdown; this file re-states and adapts for current state.

---

## 0. Assumptions

1. **A rule visitor** is a function `scan(file, ctx) → Finding[]` with metadata `{ id, version, kind, dependencies }`. The registry is a single TS map keyed by rule ID.
2. **`Finding` shape**: matches the model's §9.2 contract. The repo layer (`insertFinding`) is already idempotent on `finding_id` from Phase 3.
3. **Visitor dispatch** is per-file, sequential inside one worker; rule order is irrelevant since each rule is independent.
4. **AST traversal** uses `@babel/traverse` with the `NoScope` flag where possible (faster, no scope pollution), but switching to full scope is fine if visitor simplicity wins.
5. **Stubs for 20 deferred rules** are present in the registry from day one. Every stub: returns `[]` findings, but registered with the metadata from §6.1 so `dewebix explain WX-FOO` works in M2 (it can show "rule registered, deferred to <milestone>"). The placeholder/supersedes table below pins exactly which stub lands in which later milestone so there is no ambiguity when M2/M3/M4 readers come looking.
6. **Each M1 rule has ≥3 unit tests** (positive, negative, tricky case). Each test pins a fixture or inline AST.

---

## 1. Scope

### In — seven M1 rules

| Rule ID          | What it detects                                                                                                                          | Key facts extracted                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `WX-IMPORT`      | `import … from 'webix'`, `require('webix')`, `window.webix`, `import webix from 'webix'`                                                | entry style (`module` \| `global`); resolved version (if any)                                        |
| `WX-UI-ROOT`     | `webix.ui({…})`, `webix.ui({...}, container)`                                                                                            | mount style: document root / `container:` ref / inside wrapper; full config object AST captured       |
| `WX-VIEW`        | every `view: "<type>"` occurrence (incl. nested in layouts)                                                                             | view type; config keys used; parent chain (deferred; computed in M2); id if present                   |
| `WX-ID-DEF`      | `id:` in Webix view configs                                                                                                              | id string; defining file/span; view type                                                             |
| `WX-ID-REF`      | `$$("x")`, `webix.$$("x")`, dynamic `$$(expr)`                                                                                          | id (or `dynamic:true`); member access chain (the externally consumed API)                             |
| `WX-CSS-SELECTOR`| any `.webix_*` selector in app stylesheets                                                                                               | selector; file; which detected view types it plausibly targets (computed in M2)                       |
| `WX-COLLECTION`  | `new webix.DataCollection(…)`, `new webix.TreeCollection(…)`                                                                             | id/variable; initial `url`/`proxy`; consumers                                                        |

### In — rule registry

- `src/rules/registry.ts` — `Map<string, Rule>`; `registerRule`, `getRule`, `allRules()`, `rulesFor(kind)`.
- `src/rules/types.ts` — `Rule`, `Finding`, `RuleContext`, `RuleVisitor` shapes.
- `src/rules/run.ts` — `runRulesOnFile(file, ast, ctx) → Finding[]` — iterates registry.
- `src/rules/dispatch.ts` — chooses between AST visitor and regex-fallback scanner per file (consumes outputs from Phase 4).
- 20 stubs in `src/rules/stubs/` — one file per deferred rule; each is a no-op `scan(): Finding[]`. **These are placeholder files superseded by full implementations in later milestones** (see table below). The stub itself is never the production source of truth — when the full impl lands, the stub file is deleted from `stubs/` and the real visitor takes its slot in `src/rules/`. The 20 IDs themselves are stable across the supersession.
- `src/rules/index.ts` — barrel export.

### Tests per rule (≥ 3 each)

- Positive: known-good source emits expected finding(s).
- Negative: source that resembles but is not Webix emits no findings (e.g., a `$$` alias to a different lib).
- Tricky: e.g., for `WX-ID-REF`, dynamic `$$(expr)` and `_.$view` member-access chain.

---

## 2. File-level decomposition

```
src/
  rules/
    types.ts                   # Rule, Finding, RuleContext, RuleVisitor
    registry.ts                # rule registration + iteration
    dispatch.ts                # AST vs regex-fallback per-file
    run.ts                     # runRulesOnFile()
    index.ts                   # barrel
    wx-import.ts               # M1 rule
    wx-ui-root.ts              # M1 rule
    wx-view.ts                 # M1 rule
    wx-id-def.ts               # M1 rule
    wx-id-ref.ts               # M1 rule
    wx-css-selector.ts         # M1 rule (delegates to css-scanner output)
    wx-collection.ts           # M1 rule
    stubs/
      # --- 16 stubs superseded by M2's full implementations ---
      wx-event.ts              # placeholder; M2 deletes this stub and ships the real visitor
      wx-template.ts           # placeholder; superseded by M2
      wx-css-prop.ts           # placeholder; superseded by M2
      wx-skin.ts               # placeholder; superseded by M2 (numeric constants for analyze layout)
      wx-html-helper.ts        # placeholder; superseded by M2
      wx-locale.ts             # placeholder; superseded by M2
      wx-misc-global.ts        # placeholder; superseded by M2
      wx-wrapper.ts            # placeholder; superseded by M2 (analyze wrappers needs the
                               #            4 detection heuristics + L0-L3 classification)
      wx-proxy-def.ts          # placeholder; superseded by M2
      wx-proxy-url.ts          # placeholder; superseded by M2
      wx-ajax.ts               # placeholder; superseded by M2
      wx-proto.ts              # placeholder; superseded by M2
      wx-proto-use.ts          # placeholder; superseded by M2 (depends on wx-proto)
      wx-id-ref-member.ts      # placeholder; superseded by M2 (auxiliary extension of WX-ID-REF)
      wx-event-handler.ts      # placeholder; superseded by M2 (auxiliary extension of WX-EVENT)
      wx-layout.ts             # placeholder; superseded by M2 (analyze layout needs §6.3 tree builder)
      # --- 3 stubs superseded by M3 ---
      wx-dp.ts                 # placeholder; superseded by M3
      wx-sync.ts               # placeholder; superseded by M3
      wx-bind.ts               # placeholder; superseded by M3
      # --- 1 stub superseded by M4 ---
      wx-jet.ts                # placeholder; superseded by M4 (full inventory + routes)
      # Note: 16 stub deletions land in M2; 3 in M3; 1 in M4. Total = 20.
    README.md                  # rule index (per archive §3.9)
tests/
  unit/
    rules/
      wx-import.test.ts
      wx-ui-root.test.ts
      wx-view.test.ts
      wx-id-def.test.ts
      wx-id-ref.test.ts
      wx-css-selector.test.ts
      wx-collection.test.ts
      registry.test.ts         # all 27 rules registered; 20 stubs return []
```

---

## 3. Acceptance criteria

- [ ] Each of the seven M1 rules has ≥ 3 unit tests (positive, negative, tricky).
- [ ] All 27 rule IDs (25 spec + 2 auxiliary) are registered; 20 stubs return `[]` for any input.
- [ ] `runRulesOnFile(fixture, …)` for each M1 fixture file produces the expected findings (snapshot).
- [ ] No finding emitted twice from re-running on the same input (deterministic ordering by `finding_id`).
- [ ] `src/rules/README.md` lists all 27 rules with their milestone.

## Verification

```bash
npm test -- --grep rules
```

---

## 4. Tasks

### Task 5.1 — Rule types and registry

**Description:** `src/rules/{types,registry,index}.ts`. Define `Finding` matching §9.2 (id, rule, filePath, span, entityId?, symbol?, snippet, confidence, risk, suggestedAction, data?). Registry stores `{ id, version, visitor, kind, dependencies }`.

**Acceptance:**
- [ ] 27 rule IDs registered (7 real + 20 stubs).
- [ ] No `any` in exported types.

**Files touched:** `src/rules/types.ts`, `src/rules/registry.ts`, `src/rules/index.ts`.

### Task 5.2 — Implement seven M1 rules

**Description:** Per-rule visitors as listed in §1 above. Each emits `Finding` records with stable IDs (`findingIdHash(rule, normalizedAstPath, entityId)` per §9.4, computed by `src/util/hashing.ts` from Phase 4).

**Acceptance:**
- [ ] Each rule's test file has ≥ 3 tests (positive / negative / tricky).
- [ ] No rule silently swallows failures (errors thrown or captured, not lost).

**Files touched:** `src/rules/wx-{import,ui-root,view,id-def,id-ref,css-selector,collection}.ts`, test files per rule.

### Task 5.3 — Stub 20 deferred rules

**Description:** Each deferred rule gets a stub that returns `[]` and a short doc comment naming the milestone that supersedes it. The stub/supersedes map (20 stubs total: 16 → M2, 3 → M3, 1 → M4) is the authoritative cross-phase reference for follow-up plans; any drift is caught by `tests/unit/rules/registry.test.ts`.

**Acceptance:**
- [ ] All 20 IDs present in the registry.
- [ ] Each stub's doc comment names the superseding milestone.
- [ ] No stub emits a finding (test asserts).
- [ ] `registry.test.ts` cross-asserts: of the 20 stubs, 16 are marked "superseded by M2", 3 by "M3", 1 by "M4".

**Files touched:** `src/rules/stubs/wx-{…}.ts`, `tests/unit/rules/registry.test.ts`.

### Task 5.4 — Per-file dispatch

**Description:** `runRulesOnFile(file, astOrRaw, ctx)` — iterates registry, calls each visitor. Handles AST visitors vs CSS regex paths automatically.

**Acceptance:**
- [ ] AST-bound visitors called for AST-bearing files.
- [ ] `WX-CSS-SELECTOR` driven by the CSS-scanner output (not the AST).
- [ ] Idempotent re-runs.

**Files touched:** `src/rules/run.ts`, `src/rules/dispatch.ts`.

### Task 5.5 — Rules README

**Description:** Per archive §3.9, list all 27 rules with one-line descriptions + milestone.

**Acceptance:**
- [ ] `src/rules/README.md` exists and is up to date.

**Files touched:** `src/rules/README.md`.

---

## 5. Checkpoint (post-Phase-5)

- [ ] `npm test --grep rules` green.
- [ ] Each M1 rule has ≥ 3 unit tests.
- [ ] 20 deferred rule stubs present in registry, zero findings.
- [ ] Rule registry README enumerates all 27 IDs.
- [ ] `Finding` shape matches §9.2.

## 6. Commit guidance

- Commit 1: `feat(rules): registry, types, dispatch (no implementations)`.
- Commit 2: `feat(rules): WX-IMPORT, WX-UI-ROOT, WX-VIEW visitors + tests`.
- Commit 3: `feat(rules): WX-ID-DEF, WX-ID-REF visitors + tests`.
- Commit 4: `feat(rules): WX-CSS-SELECTOR, WX-COLLECTION visitors + tests`.
- Commit 5: `feat(rules): 20 deferred-rule stubs (registry, no findings; each stub carries its supersedes-to milestone)`.
- Commit 6: `docs(rules): rule registry README enumerates all 27 IDs`.
