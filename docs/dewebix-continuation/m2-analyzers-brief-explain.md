# Milestone M2 — Analyzers, Brief, Explain, Cookbook, Risk

**Goal:** Land the M2 row of `docs/initial-spec.md` §18. After this milestone: `dewebix analyze component`, `analyze blast-radius`, `analyze layout`, `analyze proxies`, `analyze styles`, `analyze wrappers`, `graph`, `brief`, `explain`, plus the file-risk roll-up (§10.2), the risk matrix CSV, and the cookbook v1.

---

## 0. Prerequisites

M1-DONE confirmed:

- ✅ SQLite index with §7.1 M1-subset DDL live and populated by `dewebix sweep`.
- ✅ Seven M1 rules emitting findings.
- ✅ Hash cache, worker pool, babel-based scanners.
- ✅ Fixtures + recall-audit in place.
- ✅ Commands wired; reporters stable.

M2 **assumes M1 is green**. Do not start M2 work until `m1-phase-7` is complete and the `m1-complete` tag is cut.

---

## 1. Assumptions

1. **No new third-party deps** beyond spec §16: `recast` + `postcss` + `enhanced-resolve` (+ scss/less syntaxes) + `parse5` (HTML entry files; defer if absent in fixtures).
2. **Risk model (§10) lives in one module** (`src/risk/`) with tests asserting each factor token's effect.
3. **Rule stubs from M1 get unmasked** in priority order here. Each newly-realized rule lands with its consumer analyzer so the analyzer never reads from an empty stub.
4. **Brief is index-derived** — no new analysis. Every sentence in `agent-brief.md` must be derivable from existing JSON.
5. **Cookbook v1** ships the minimum §14 set as markdown files; rendered by `explain recipe:<name>`. Format kept simple (no templating engine).
6. **CLI back-compat**: existing M1 commands still function. New commands add to the surface; nothing removed.

---

## 2. Scope

### In — additional rule visitors (landing with their consumers)

The 20 M1 stubs unblock selectively. **16 land in M2**, 3 in M3, 1 in M4 (the supersedes map is authoritative in `m1-phase-5-rule-visitors.md` §2; any drift is caught by the registry test).

| Rule               | Lands in M2 because                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `WX-PROTO`         | needed by `analyze component` (proto chain in dossier)                                                                              |
| `WX-PROTO-USE`     | needs `WX-PROTO`                                                                                                                   |
| `WX-PROXY-DEF`     | needed by `analyze proxies`                                                                                                        |
| `WX-PROXY-URL`     | needed by `analyze proxies` (URL prefix resolution)                                                                                |
| `WX-AJAX`          | needed by `analyze proxies`                                                                                                        |
| `WX-EVENT`         | needed by `analyze component` (events table)                                                                                       |
| `WX-TEMPLATE`      | needed by `analyze component` (template inventory)                                                                                 |
| `WX-CSS-PROP`      | needed by `analyze styles` (config-side css)                                                                                       |
| `WX-HTML-HELPER`   | needed by `analyze component` (DOM-escape detection)                                                                               |
| `WX-LOCALE`        | needed by `analyze component` (locale flags)                                                                                      |
| `WX-MISC-GLOBAL`   | needed by `analyze component` (utility usage)                                                                                      |
| `WX-ID-REF-MEMBER` | AST extension of WX-ID-REF: tracks `.foo()` chains on `$$("x")`                                                                   |
| `WX-EVENT-HANDLER` | Extends WX-EVENT with handler-scope analysis                                                                                       |
| `WX-SKIN`          | needed by `analyze layout` (numeric skin constants)                                                                                |
| `WX-LAYOUT`        | needed by `analyze layout` (§6.3 normalized layout tree builder; consumes rows/cols/gravity/resizer/batch signals)                  |
| `WX-WRAPPER`       | needed by `analyze wrappers` — §6.2's 4 detection heuristics + L0–L3 classification + layout-hazard annotation (see BLOCKING-4 note below) |

**Deferred to M3 (with their consumers):** `WX-DP`, `WX-COLLECTION` (already M1; M3 usages), `WX-SYNC`, `WX-BIND`.
**Deferred to M4:** `WX-JET` (full inventory + routes per §4 N4, deferred because Jet is reported-not-migrated).

> **BLOCKING-4 reconciliation — `WX-WRAPPER` lands in M2.** Earlier plans listed WX-WRAPPER as a M4-only realization. That made the M2 acceptance gate "`brief`'s first-target pick matches the lowest-file-risk sealed candidate" unsatisfiable, because "sealed" is the L0 class which is computed by WX-WRAPPER. The chosen resolution is **(a) promote `WX-WRAPPER` to M2**, alongside the rest of `analyze wrappers`'s dependencies. M4 keeps its wrapper codemod and the L2/L3 `--force` gating unchanged; it consumes the M2-realized rule rather than re-implementing it. The same fix applies to `WX-LAYOUT`, which is needed by `analyze layout` and would have caused the same kind of unsatisfiable acceptance gate. Both moves are reflected in `m4-codemods.md` (Task M4.8 removed; M4 just uses the rule).

### In — analyzers (8 commands)

Each analyzer queries the index (no re-parse unless codemod needs it).

- `analyze component <entity>` — produces the §8.1 dossier: identity, full config (normalized JSON), consumed-API table, events, data links, style hooks (both directions), layout context (own + parent), wrapper linkage, open findings, ledger status.
- `analyze blast-radius <entity> [--depth N] [--csv <path>]` — transitive closure over `{references, syncs_with, binds, saves_to, loads_from, styles, wraps, leaks, contains¹}` (M2 contains²; full M3).
- `analyze layout <entity|file>` — normalized layout tree per §6.3; CSS suggestions with skin constants resolved to numeric pixels.
- `analyze proxies` — endpoint table; transform bodies verbatim; HTTP contract per endpoint.
- `analyze styles [--for <entity>]` — `.webix_*` selectors targeting detected view types; config-css contributions.
- `analyze wrappers` — L0-L3 classification per §6.2 (driven by `WX-WRAPPER`, which lands fully in M2 — see BLOCKING-4 reconciliation above); external prop/callback contracts.
- `analyze risk [--file]` — §10.1 factor table or §10.2 file roll-up.
- `graph [--around <entity>] [--format dot|mermaid|json]` — typed dependency graph export.

Plus:

- `brief` — generates `.dewebix/agent-brief.md` with the 10 §8.3 sections.

Plus M2-pre-existing:

- `explain <ruleId|findingId|recipe:name>` — rule doc / finding context / recipe w/ code sketch.

### In — cookbook v1 (stored as markdown under `src/recipes/data/`)

§14 minimum set: `layout`, `datatable`, `treetable`, `tree`, `list`, `form`, `window/popup/context`, `tabview/multiview/accordion`, `select-family`, `template`, `collection/sync/bind`, `proxy/ajax/dataprocessor`, `protoUI`, `dom-helpers`, `misc-globals`, `styles`. Each markdown file: vanilla-first target + config-gated library alternative + small code sketch.

### In — risk model

- `src/risk/factors.ts` — single module with the §10.1 factor table; each factor is a function `(ctx) => 0|1|2|3`; sum clamped 0-5.
- `src/risk/file-rollup.ts` — §10.2 per-file additive scorer; clamps 0-100; band function.
- Tests pin each factor's increment on the fixture corpus.
- `explain risk` prints the §10.1 factor table; `explain risk --file` prints the §10.2 signal table.

### In — index migrations

- `src/index/sql/0002-add-relations-extensions.sql` — adds columns to `relations` if M2 needs new edge types that M1 didn't pre-declare (e.g., `saves_to`, `loads_from`, `syncs_with`, `binds`, `wraps`, `leaks`). Verify table coverage against M1 schema first; only add what's missing.
- `src/index/sql/0003-add-relations-leak-kind.sql` — same, only if needed.

(Read the M1-DDL from `src/index/sql/0001-init.sql`. Don't change existing columns.)

### Tests

- Per-analyzer unit tests.
- Recall-audit for newly added rules (extends `tests/integration/recall-audit.test.ts`).
- Risk-consistency test (`tests/integration/risk-consistency.test.ts`): for every fixture file, the §10.2 file band is not "lower" than the band implied by the highest §10.1 entity risk. The spec §17 specifies this test.
- Brief section count test (10 sections present).
- L2 fixture's hidden referrer appears with `leaks(registry)` in `relation_path` for blast-radius.
- L0 fixture's skin constants are numeric in `analyze layout` output.

---

## 3. File-level decomposition

```
src/
  rules/
    wx-{proto,proto-use,proxy-def,proxy-url,ajax,event,event-handler,
        template,css-prop,html-helper,locale,misc-global,
        id-ref-member,skin,layout,wrapper}.ts
  analyzers/
    component.ts
    blast-radius.ts
    layout.ts
    proxies.ts
    styles.ts
    wrappers.ts
    risk.ts
  graph/
    index.ts                # typed graph builder
    exporters/{dot,mermaid,json}.ts
  brief/
    brief.ts                # orchestrates analyzers
    sections/               # one module per §8.3 section
  explain/
    explain.ts              # dispatches rule|finding|recipe
    recipes-loader.ts
  risk/
    factors.ts              # §10.1
    file-rollup.ts          # §10.2
  recipes/
    data/
      layout.md
      datatable.md
      ...
      styles.md
  commands/
    analyze.ts              # subcommands: component, blast-radius, layout, proxies, styles, wrappers, risk
    graph.ts
    brief.ts
    explain.ts
  index/
    sql/
      0002-add-relations-extensions.sql   (or short TODO if M1 covers it)
tests/
  unit/
    analyzers/{component,blast-radius,layout,proxies,styles,wrappers,risk}.test.ts
    graph/{dot,mermaid,json}.test.ts
    brief/sections/*.test.ts
    explain/{explain,recipes-loader}.test.ts
    risk/{factors,file-rollup}.test.ts
    rules/{wx-proto,wx-proxy-def,...}.test.ts
  integration/
    brief-sections.test.ts           # asserts all 10 sections present
    risk-consistency.test.ts         # §10.2 vs §10.1 monotonicity
    blast-radius-l2-fixture.test.ts  # leaks(registry) appears
    layout-skin-numeric.test.ts
    proxies-verbatim-transforms.test.ts
tests/
  fixtures/
    corpus/                          # GROWS in M2:
      app/
        proto/                       # new: WX-PROTO fixture(s)
        proxies/                     # new: WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX
        events/                      # new: WX-EVENT
        templates/                   # new: WX-TEMPLATE w/ #prop#
        skin/                        # new: WX-SKIN
        leaky-wrapper/               # new: WX-WRAPPER inventory + L2 fixture for M2 wraps-classification
        wrappers/                   # new: WX-WRAPPER sealed/registry-leaky L0/L1/L2 fixtures
        layout/                     # new: WX-LAYOUT rows/cols/gravity/resizer fixture(s)
      expected-findings.json         # extended
```

---

## 4. Acceptance criteria (verbatim §17 acceptance M2)

- [ ] `analyze blast-radius` CSV matches §8.2 schema.
- [ ] L2 fixture's hidden referrer appears with `leaks(registry)` in `relation_path`.
- [ ] `analyze layout` resolves skin constants to numeric pixels (not symbolic).
- [ ] `analyze proxies` reproduces transform bodies verbatim.
- [ ] `brief` emits all 10 §8.3 sections; first-target pick matches lowest-file-risk sealed candidate. "Sealed" here means L0-classified wrapper via `WX-WRAPPER`, which lands in M2 — see BLOCKING-4 reconciliation above.
- [ ] Risk-consistency test (§17) green for all M2 fixtures.
- [ ] `analyze component` dossier includes consumed-API table (drives §8.1 contract).
- [ ] `graph --format dot|mermaid|json` emits valid output for the test corpus.

## Verification

```bash
npm test -- --grep analyzers
npm test -- --grep brief
npm test -- --grep explain
npm test -- --grep risk
npm test -- --grep graph
npm test -- --grep rules    # includes new M2 rules
```

Manual smoke (`tests/integration/...`):

1. `dewebix brief` on corpus; assert all 10 sections present; assert first-target pick resolves to a real entity.
2. `dewebix analyze blast-radius id:ordersGrid --csv out.csv`; assert CSV header matches §8.2 exactly.
3. `dewebix analyze layout <file>`; assert skin constants are integers (not `'$active.inputHeight'`).
4. `dewebix explain recipe:datatable`; prints markdown content from `src/recipes/data/datatable.md`.

---

## 5. Tasks

### Task M2.1 — Land 16 additional rule visitors

**Description:** Implement the 16 rule visitors listed in §2 table above; remove the corresponding 16 M1 stubs from `src/rules/stubs/` (the wx-wrapper.ts and wx-layout.ts stubs are deleted here per BLOCKING-2/BLOCKING-4 reconciliation). Each new visitor gets ≥ 3 unit tests and is wired into the registry.

**Acceptance:**
- [ ] All 16 listed IDs no longer stubs (registry test confirms 4 stubs remain: WX-DP, WX-SYNC, WX-BIND, WX-JET).
- [ ] Each has the standard 3-test floor.
- [ ] Recall audit extended; `WX-WRAPPER` and `WX-LAYOUT` fixtures added under `tests/fixtures/corpus/app/wrappers/` and `…/layout/`.

**Files touched:** `src/rules/wx-{...}.ts`, deleted `src/rules/stubs/wx-{wrapper,layout,event,template,css-prop,skin,html-helper,locale,misc-global,proxy-def,proxy-url,ajax,proto,proto-use,id-ref-member,event-handler}.ts`, updated `src/rules/registry.ts` and tests.

### Task M2.2 — Index extensions (if needed)

**Description:** Migration `0002-...` adding columns only (never altering existing ones). Run integration test on a v1 DB to confirm forward migration.

**Acceptance:**
- [ ] M1 DB opens via M2 code without data loss.
- [ ] M2 migrations idempotent.

**Files touched:** `src/index/sql/0002-*.sql`, `src/index/migrations.ts`.

### Task M2.3 — Risk model (`src/risk/`)

**Description:** Implement factors + file roll-up. Determinism: same input → same score.

**Acceptance:**
- [ ] Each factor unit-tested with a positive fixture.
- [ ] File roll-up band function tested at all 4 boundaries (0/21/46/71).

**Files touched:** `src/risk/factors.ts`, `src/risk/file-rollup.ts`, tests.

### Task M2.4 — Analyzers (8 commands)

**Description:** Each analyzer reads the index and produces structured output matching the spec.

**Acceptance:**
- [ ] All 8 subcommands implemented.
- [ ] Each emits JSON / CSV / table per the reporter.
- [ ] L2 fixture test green; L0 layout-skin-numeric test green.

**Files touched:** `src/analyzers/{...}.ts`, `src/commands/analyze.ts`, bin updates.

### Task M2.5 — Graph export (dot/mermaid/json)

**Description:** Build typed graph from relations; export via three formatters. Round-trippable for JSON.

**Acceptance:**
- [ ] Graph output deterministic.
- [ ] JSON round-trips.

**Files touched:** `src/graph/...`, `src/commands/graph.ts`.

### Task M2.6 — Brief generator

**Description:** 10 sections per §8.3; index-derived; deterministic.

**Acceptance:**
- [ ] All 10 sections present.
- [ ] First-target matches lowest-file-risk sealed candidate.
- [ ] Section ordering stable.

**Files touched:** `src/brief/...`, `src/commands/brief.ts`.

### Task M2.7 — `explain` command + recipes loader

**Description:** Dispatcher: rule → doc, finding → contextualized doc, recipe → markdown body from `src/recipes/data/`.

**Acceptance:**
- [ ] `explain WX-IMPORT` → 6.1 row.
- [ ] `explain finding_id` → contextualized view.
- [ ] `explain recipe:<name>` → markdown body.

**Files touched:** `src/explain/...`, `src/commands/explain.ts`.

### Task M2.8 — Cookbook v1 (16 markdown files)

**Description:** Author 16 markdown files in `src/recipes/data/` per §14. Vanilla-first default + library-opt-in alternative + small code sketch.

**Acceptance:**
- [ ] All 16 recipes present.
- [ ] Each parseable by `explain recipe:<name>`.

**Files touched:** `src/recipes/data/*.md`.

### Task M2.9 — Bin integration

**Description:** Wire `analyze` (with subcommands), `graph`, `brief`, `explain` in `bin/dewebix.ts`. Update stub error codes (`E_NOT_IMPLEMENTED_M2` for M3+).

**Acceptance:**
- [ ] All new commands exit 0 on corpus.
- [ ] M3+ stubs emit `E_NOT_IMPLEMENTED_M3`.

**Files touched:** `src/bin/dewebix.ts`.

### Task M2.10 — Documentation

**Description:** Update README to list M2 commands. Update `docs/dewebix-continuation/spec.md` to mark M2 complete.

**Acceptance:**
- [ ] README lists all M2 commands.
- [ ] All commands linked to spec sections.

**Files touched:** `README.md`.

---

## 6. Checkpoint (post-M2)

- [ ] All 8 analyzers implemented and tested.
- [ ] `brief` emits all 10 §8.3 sections.
- [ ] Risk-consistency test (§17) green for all M2 fixtures.
- [ ] L2 fixture's hidden referrer appears in blast-radius with `leaks(registry)`.
- [ ] L0 fixture's skin constants numeric in `analyze layout`.
- [ ] Cookbook v1 ships with 16 recipes.
- [ ] No M1 tests regress.

## 7. Commit guidance

- Commit 1: `feat(rules): WX-PROTO, WX-PROTO-USE + tests`.
- Commit 2: `feat(rules): WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX + tests`.
- Commit 3: `feat(rules): WX-EVENT, WX-EVENT-HANDLER, WX-TEMPLATE + tests`.
- Commit 4: `feat(rules): WX-CSS-PROP, WX-HTML-HELPER, WX-LOCALE, WX-MISC-GLOBAL + tests`.
- Commit 5: `feat(rules): WX-ID-REF-MEMBER, WX-SKIN + tests`.
- Commit 5a: `feat(rules): WX-LAYOUT full realization (§6.3 builder) + tests`.
- Commit 5b: `feat(rules): WX-WRAPPER full realization (§6.2 heuristics + L0–L3 + hazard) + tests`.
- Commit 6: `feat(index): migration 0002 (extensions only, no destructive changes)`.
- Commit 7: `feat(risk): factors + file roll-up (§10)`.
- Commit 8: `feat(analyzers): component + blast-radius + layout`.
- Commit 9: `feat(analyzers): proxies + styles + wrappers + risk`.
- Commit 10: `feat(graph): dot + mermaid + json exporters`.
- Commit 11: `feat(brief): 10-section agent brief per §8.3`.
- Commit 12: `feat(explain): rule|finding|recipe dispatch + recipes loader`.
- Commit 13: `feat(recipes): cookbook v1 (16 markdown files)`.
- Commit 14: `feat(bin): wire M2 commands; update M3+ stubs to E_NOT_IMPLEMENTED_M3`.
- Commit 15: `docs(readme): M2 command surface`.

---

## 8. M2-DONE Concluding Checks

- [ ] `dewebix brief && dewebix analyze blast-radius && dewebix analyze layout && dewebix analyze proxies` exit 0 on corpus.
- [ ] Recall-audit extended to cover all M2 rule IDs.
- [ ] Tag `m2-complete` cut.
- [ ] Risk-consistency test in CI.
- [ ] Hand off to M3 phase (`m3-plan-ledger-verify.md`).
