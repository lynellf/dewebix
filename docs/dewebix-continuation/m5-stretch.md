# Milestone M5 (stretch) — Watch Mode, Jet Deep-Dive, Parity Stubs

**Goal:** Land the M5 (stretch) row of `docs/initial-spec.md` §18. Spec marks M5 as a stretch — no formal acceptance gate. We land the highest-value items and tag them as "experimental" until promoted.

---

## 0. Prerequisites

- ✅ M4-DONE confirmed: codemods live (WX-WRAPPER consumed from M2).

---

## 1. Assumptions

1. **Stretch scope is discretionary.** Pick the items with the highest return on user value.
2. **All M5 commands** are guarded behind `--experimental` unless explicitly listed in the spec.
3. **No formal spec acceptance gate** — verification is manual smoke + tests.
4. **Watch mode** uses `fs.watch` (cross-platform enough; `chokidar` deferred if not already needed).
5. **No new deps** if avoidable. `chokidar` only if `fs.watch` proves inadequate.

---

## 2. Scope

### In — three stretch items

| Item                                  | Spec | Notes                                                                                       |
| ------------------------------------- | ---- | ------------------------------------------------------------------------------------------- |
| Watch mode                            | §18   | `dewebix watch` re-scans on file change; respects hash cache so unchanged files skip fast.  |
| Jet deep-dive                         | §18   | `analyze jet` enumerates `webix-jet` `JetView` subclasses, route definitions, app wiring.   |
| Parity-test stub generation           | §18   | `dewebix parity --emit-stubs` produces Playwright skeletons from detected ids/labels — does NOT run them. |

### In — optional polish

| Item                                          | Notes                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `experimental-layout-skeleton` lifted to M5   | Per-spec, M4 lists it as M5 stretch item; we promote it under `--experimental`.                 |
| `dewebix help --format json` JSON for M2-M5 commands | Already promised in spec §20.                                                                  |

### Out (deferred from spec §20 future work)

- Screenshot capture / visual diff (out of scope per §1 N2).
- Full Playwright test generation (we emit stubs only).
- `map-api-contracts` standalone inventory (lives in `analyze component`).
- CSS codemod.
- Datatable-specific migration assistant.

---

## 3. File-level decomposition

```
src/
  commands/
    watch.ts
    parity.ts                       # --emit-stubs only
  analyzers/
    jet.ts                          # jet deep-dive
  codemods/
    helpers/
      experimental-layout-skeleton.ts   # promote from M4 to M5
  report/
    help-json.ts                    # §20 JSON help
tests/
  unit/
    commands/{watch,parity}.test.ts
    analyzers/jet.test.ts
    codemods/helpers/experimental-layout-skeleton.test.ts
  integration/
    watch-snapshot.test.ts
    parity-stubs-emit.test.ts
```

---

## 4. Acceptance criteria (informal, since spec §18 marks M5 stretch)

- [ ] `dewebix watch` re-scans on file change and reflects in the index.
- [ ] `dewebix analyze jet` enumerates Jet views + routes from fixture.
- [ ] `dewebix parity --emit-stubs` produces Playwright skeleton files (does not run them).
- [ ] `dewebix help --format json` emits schemas for all M1-M5 commands.
- [ ] `experimental-layout-skeleton` codemod produces a `.react-skeleton.tsx` next to source without deleting the original.

## Verification

```bash
npm test -- --grep m5
npm test -- --grep watch
npm test -- --grep jet
npm test -- --grep parity
```

Manual smoke:

1. Modify a fixture file with `dewebix watch` running; confirm `sweep --incremental` would re-scan only that file.
2. Add a small Jet app fixture; `dewebix analyze jet` lists each `JetView`.
3. Run `dewebix parity --emit-stubs out/`; assert `*.spec.ts` files exist with `test.skip()` calls.

---

## 5. Tasks

### Task M5.1 — Watch mode

**Description:** `src/commands/watch.ts`. Debounced file change events; on change, run incremental sweep.

**Acceptance:**
- [ ] Adds new files to index.
- [ ] Removes deleted files from index.
- [ ] Hash cache respected.

**Files touched:** `src/commands/watch.ts`, tests.

### Task M5.2 — Jet deep-dive

**Description:** Full `analyze jet`; reads `WX-JET` (still inventory-only) + auxiliary rules for routes/views.

**Acceptance:**
- [ ] Lists all `JetView` subclasses with file/span.
- [ ] Lists route definitions.

**Files touched:** `src/analyzers/jet.ts`, tests.

### Task M5.3 — Parity stub generation (no execution)

**Description:** Reads config-level `id:` and `label:` values; emits Playwright spec stubs with `test.skip()` calls. **Never runs tests.**

**Acceptance:**
- [ ] Generated spec files exist.
- [ ] Each `test.skip()` includes the original id/label.

**Files touched:** `src/commands/parity.ts`, tests.

### Task M5.4 — `experimental-layout-skeleton`

**Description:** Promoted from M4. Codemod generates `<name>.react-skeleton.tsx` beside source. Source never deleted. Skeleton marked experimental in header.

**Acceptance:**
- [ ] Skeleton file written.
- [ ] Source untouched.
- [ ] Header marks it experimental.

**Files touched:** `src/codemods/helpers/experimental-layout-skeleton.ts`, tests.

### Task M5.5 — JSON help

**Description:** `dewebix help --format json` emits command schemas for all M1-M5 commands (per spec §20).

**Acceptance:**
- [ ] All commands represented.
- [ ] Stable format across runs.

**Files touched:** `src/report/help-json.ts`, `src/bin/dewebix.ts`.

### Task M5.6 — Bin integration

**Description:** Wire `watch`, `parity`. Update `analyze jet` subcommand.

**Acceptance:**
- [ ] All M5 commands wired.

**Files touched:** `src/bin/dewebix.ts`.

---

## 6. Checkpoint (post-M5)

- [ ] Watch mode live.
- [ ] Jet analysis live.
- [ ] Parity stub generation emits (does not run).
- [ ] Experimental layout skeleton works under `--experimental`.
- [ ] JSON help covers all commands.

## 7. Commit guidance

- Commit 1: `feat(commands): watch mode (debounced incremental sweep)`.
- Commit 2: `feat(analyzers): jet deep-dive`.
- Commit 3: `feat(commands): parity --emit-stubs (Playwright skeletons, never executed)`.
- Commit 4: `feat(codemods): experimental-layout-skeleton (always guarded)`.
- Commit 5: `feat(report): help --format json for all commands`.
- Commit 6: `feat(bin): wire M5 commands`.

---

## 8. M5-DONE Concluding Checks

- [ ] Tag `m5-complete` cut.
- [ ] README updated to mark all milestones complete.
- [ ] Spec §18 rows for M1-M5 are all green in CI / smoke.
- [ ] Future-work list (spec §20) is checked off for in-scope items, deferred for out-of-scope items.

---

## 9. Post-Run Knowledge Capture

This milestone is the natural place to retire certain infrastructure or document patterns that emerged across M1-M4. Optional `knowledge_candidates` (durable facts) for the OKF curator:

- The 26-rule catalog has a stable order; cross-milestone implementations follow M1 → M2 (rules relying only on AST) → M3 (rules consuming other rules) → M4 (rules consuming rules + wrappers).
- Ledger JSON shape is plain JSON; agents and humans can diff it.
- `Finding.id` = `<rule>:<repo-relative-path>:<sha1(rule + normalized-AST-path + entity)>[:8]`; line-number-excluded; documented in §9.4.
- Codemod safety defaults: `--dry-run` opt-in to write; uncommitted files refuse; `@generated by dewebix <version>` header required.
- SARIF 2.1.0 schema fixture lives at `tests/fixtures/schema/sarif-2.1.0.schema.json`; validator uses it directly.

These candidates are not auto-emitted; the `okf-curator` will round them up based on the run summary.
