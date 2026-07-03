# `dewebix` Continuation Spec — Phases 3-7 + M2-M5

**Status:** Draft for plan-reviewer-a
**Source spec:** `docs/initial-spec.md` (the canonical reference)
**Inherited M1 spec/plan:** `docs/archive/dewebix-m1/spec.md`, `plan.md`, and the seven phase files there
**Scope:** This document scopes all remaining implementation after a successful M1 phases 1-2.

---

## 0. What I Found (investigation snapshot)

Plan produced from local investigation only (no `.okf/` directory exists).

**Verified state of repo today (after `npm test` on main, branch `main`, two commits):**

- **Phase 1 — Tool Bootstrap:** complete. `package.json` declares `dewebix` name + bin, TS strict, `tsx` for dev, `vitest` + `@vitest/coverage-v8`, ESLint flat config + Prettier, GitHub Actions CI matrix.
- **Phase 2 — Config + Init:** complete. `src/config/{schema,defaults,probe,loader,errors}.ts` and `src/commands/init.ts` with full tests.
- **Test green baseline:** **39 tests in 7 files pass** (`vitest run` ≈ 641ms). Build (`tsc -b`) compiles.
- **Phase 3 — Index Store:** not implemented. `src/index/README.md` is an empty stub. `better-sqlite3` is **not** installed; no `src/index/sql/` directory exists.
- **Phase 4 — Scanner Framework:** not implemented. `src/scanners/README.md` empty. `@babel/parser`, `@babel/traverse`, `ignore`, `picomatch`, `node:worker_threads`-based pool are not in place.
- **Phase 5 — Rule Visitors:** not implemented. `src/rules/README.md` empty. The seven M1 rules have no visitors.
- **Phase 6 — Commands & Reporters:** partially scaffolded — `bin/dewebix.ts` registers every command (init, sweep, inventory, doctor, cache clear, plus M2+ stubs), all non-init commands emit `E_NOT_IMPLEMENTED_M1`. `src/reporters/README.md` empty; no JSON envelope / CSV / table emitters yet.
- **Phase 7 — Fixtures & Tests:** not implemented. No `tests/fixtures/corpus/` directory; no recall-audit test.
- **M2-M5:** entirely unstarted. No `src/analyzers`, no `src/plan`, no `src/codemods`, no `src/recipes`, no `src/risk`, no `.dewebix/state.json` plumbing, no SARIF.

**Validated hints from the assistant's status report:**
- 39 tests passing aligns with what I observed.
- The M1 archive (`docs/archive/dewebix-m1/`) contains detailed phase 3-7 plans and a frozen §7.1 schema, plus an M1 spec with 12 acceptance criteria. These are excellent **starting templates**, not finished work product — they need adaptation to the current implementation (e.g., real `repo.ts` and types) and were written before any tests existed, so they should be re-tested rather than trusted blindly.

**Key sources of truth:**
- `docs/initial-spec.md` — all commands, schemas, milestones, recipes, risks
- `docs/archive/dewebix-m1/{spec,plan,phase-3,phase-4,phase-5,phase-6,phase-7}.md` — frozen M1 phase-3-7 decomposition
- `src/config/schema.ts` — the locked M1 config schema (must extend, not change, in M2+)
- `src/bin/dewebix.ts` — the locked CLI surface (must extend, not break, in M2+)

**Open assumptions I'm making (reviewer can correct):**

1. **Finish M1 first**, then implement M2 → M3 → M4 → M5 in spec order. M1 completion is the cheapest path to a useful tool (§18 ordering principle), and the M1 archive already provides a validated decomposition.
2. **Reuse the M1 archive's phase 3-7 plans** as the immediate implementation contract for finishing M1 — concrete task lists, files, acceptance criteria already exist. The continuation phase files here merely re-state them with current-state adjustments and traceability, rather than re-designing them.
3. **M2 - M5 are spec-faithful implementations** — the spec is detailed enough (six pages of commands, schemas, recipes) that architecting decisions are mostly already made. The plan is mostly **sequencing + file decomposition**, not architectural debate.
4. **No new third-party deps beyond what the spec commits to in §16**: `better-sqlite3`, `@babel/parser`/`@babel/traverse`, `recast`, `postcss` (+ scss/less syntaxes), `parse5`, `enhanced-resolve`, `picomatch`, `ignore`. We do NOT add `eslint`-new, `vitest`-new, `typescript`-new, or `commander`-new deps; everything else comes in.
5. **Fixture corpus for M1 (`M1-lite`) grows into the full §17 corpus incrementally across M2-M4.** Each milestone adds the fixtures its new rules need.
6. **Backwards compatibility for the index schema (§7.1) is non-negotiable.** M2 entities/relations added in extensions only; the DDL from the M1 archive (M1 subset) is the contract.

---

## 1. Goal of the Continuation Plan

Land all remaining phases of `dewebix`:

- **M1 finish:** complete phases 3-7 → AC-1 through AC-12 in `archive/dewebix-m1/spec.md` §4 are demonstrably true.
- **M2:** landing in **acceptance M2** — analyzers, blast-radius, layout, proxies, styles, wrappers, graph, file-risk roll-up, risk matrix, brief (10 sections per §8.3), explain + cookbook v1.
- **M3:** landing in **acceptance M3** — `plan`, ledger (`mark`/`status`/`todos`), verify family (`no-webix`/`contract`/`project`), SARIF.
- **M4:** landing in **acceptance M4** — codemods (scaffold, ids, proxy, template, wrapper) plus conservative helpers.
- **M5 (stretch):** experimental layout skeleton, watch mode, Jet deep-dive, parity-test stub generation.

After this plan is fully implemented, every milestone row in spec §18 is green.

---

## 2. Why This Order

- **Finish M1 before M2.** The index schema (§7.1) is the foundation M2 reads against. Schema churn is cheap in M1, expensive after M2 reads are written.
- **M2 before M3.** M3's `plan` and `verify` are consumers of M2's analyzers and risk model; they cannot exist without them.
- **M3 before M4.** M4's codemods must obey the contract verifier in M3; the `verify contract` baseline/first build is part of M4 acceptance, but the verifier ships in M3.
- **M5 last.** Spec marks it stretch. The earlier milestones must be solid before experimental work.

This is identical to the spec's own ordering in §18 — we are not contesting it.

---

## 3. Scope and Deliverables

### 3.1 M1-finish (phases 3-7) deliverables

- Working `dewebix sweep` that builds the M1 subset of the SQLite index on a Webix codebase.
- Working `dewebix inventory [--kind X]` that queries that index.
- Working `dewebix doctor` for environment sanity.
- Working `dewebix cache clear` for index reset.
- The seven M1 rule visitors (WX-IMPORT, WX-UI-ROOT, WX-VIEW, WX-ID-DEF, WX-ID-REF, WX-CSS-SELECTOR, WX-COLLECTION) — each with ≥3 unit tests.
- A committed fixture corpus under `tests/fixtures/corpus/` exercising all seven rules + the §17 must-haves relevant to scanning.
- A recall-audit integration test (`tests/integration/recall-audit.test.ts`).
- Reporter snapshots under `tests/unit/reporters/__snapshots__/`.
- Coverage gates enforced in CI: `src/scanners/**`, `src/rules/**`, `src/index/**` ≥ 80% lines.
- Documentation updates: `README.md` usage examples, `src/rules/README.md` rule registry index, `examples/dewebix.config.json`.

### 3.2 M2 deliverables (spec §18 acceptance M2)

- `analyze component <entity>` — full dossier per §8.1.
- `analyze blast-radius <entity>` — transitive impact with §8.2 CSV schema; L2 fixture's hidden referrer appears with `leaks(registry)` in `relation_path`.
- `analyze layout <entity|file>` — normalized layout tree + CSS suggestions + hazards (§6.3); skin constants resolved to numeric pixels.
- `analyze proxies` — endpoint table + verbatim transform bodies (§6.4).
- `analyze styles [--for <entity>]` — two-direction style coupling report (§6.5).
- `analyze wrappers` — L0-L3 classification per §6.2 + contracts.
- `graph [--around <entity>] [--format dot|mermaid|json]`.
- `brief` — `agent-brief.md` with all ten §8.3 sections; first-target pick matches lowest-file-risk sealed candidate. The "sealed" classification here is the L0 wrapper class, computed by `WX-WRAPPER` which **lands fully in M2** (see §3.2 BLOCKING-4 reconciliation note).
- `explain <ruleId|findingId|recipe:name>` — rule docs + finding context + recipe with code sketch.
- **File-risk roll-up + risk matrix** (§10.2) — additive per-file score with bands; `sweep --risk` and `analyze risk --format csv` both emit.
- **Cookbook v1** — minimum recipes per §14 stored in `src/recipes/data/*.md`.
- **Risk-consistency test** (§17) — for every fixture file, file band is not "lower" than the band implied by its highest entity risk.
- `explain risk` prints §10.1 factor table; `explain risk --file` prints §10.2 signal table.

> **BLOCKING-4 reconciliation note.** Earlier versions of this continuation plan placed `WX-WRAPPER` (the §6.2 four-heuristic wrapper detector + L0–L3 classifier + layout-hazard annotation) in M4 only. That made the M2 acceptance gate "`brief`'s first-target pick matches lowest-file-risk sealed candidate" unsatisfiable, because "sealed" is the L0 class that WX-WRAPPER computes. The resolution chosen here is **(a) promote `WX-WRAPPER` to M2** alongside the rest of `analyze wrappers`'s dependencies. M4 keeps its wrapper codemod and the L2/L3 `--force` gating unchanged; M4 consumes the realized rule rather than re-implementing it. The symmetric move applies to `WX-LAYOUT` (unassigned in earlier plans, but required by M2's `analyze layout`). The authoritative cross-phase rule-supersedes map (16 stubs → M2, 3 → M3, 1 → M4) lives in `plan.md` §"Cross-phase rule-supersedes map" and `m1-phase-5-rule-visitors.md` §2.

### 3.3 M3 deliverables (spec §18 acceptance M3)

- `plan [--waves] [--unit <entity>] [--strategy strangler]` — topological order over typed graph; L3 wrappers co-wave'd; cycles reported; wave 0 for prerequisites.
- `verify no-webix <path…> [--allow <ruleId,…>]` — exit codes per §9.3; SARIF option.
- `verify contract <wrapper> [--baseline <file>]` — snapshot/diff wrapper external API.
- `verify project` — runs `verify.*Command` from config; reports usage delta since last scan.
- `todos [path…]` — lists structured `DEWEBIX-TODO[RULE]` markers.
- `mark <entity> --status …` — updates `.dewebix/state.json`.
- `status` — ledger + coverage %; suggested next unit.
- **SARIF 2.1.0** emitter for `sweep` and `verify no-webix` (per §9.5).
- **Ledger** (`state.json`) committed at `.dewebix/state.json`; per-entity `{ status, updatedAt, notes, by, remainingRisks }`; plan hash check with stale warning.

### 3.4 M4 deliverables (spec §18 acceptance M4)

- `refactor scaffold <entity> --out <dir>` (§12.1) — generates React skeleton + mapping notes + structured TODO markers; preserves formatting.
- `refactor ids <path…> [--mode shim|registry]` (§12.2) — `$$("x")` → `getWidget("x")` shim or typed registry.
- `refactor proxy <proxyName> --out <dir>` (§12.3) — fetch-based ES6 module.
- `refactor template <entity>` (§12.4) — `#prop#` → JSX render functions.
- `refactor wrapper <entity>` (§12.5) — swap innards preserving external contract; L2/L3 refuse without `--force`; baseline/contract verify round-trip.
- Conservative helpers: `annotate-webix-usage`, `extract-data-fetch`, `extract-event-handlers`, `remove-dead-webix-imports`, `experimental-layout-skeleton`.
- Codemod behavior: `--dry-run` prints unified diff; `--write` applies; emits change manifest to stdout/`--manifest <path>`; refuses uncommitted files unless `--allow-dirty`; generated files carry `@generated by dewebix <version>` header.
- Test assertions: applying printed diff == `--write` result; L0 fixture contract baseline/post diff is empty; L2 fixture `refactor wrapper` refuses without `--force`.

### 3.5 M5 (stretch) deliverables (spec §18)

- `experimental-layout-skeleton` — generates `<name>.react-skeleton.tsx` beside source, never production-ready.
- **Watch mode** — re-scan on file-change events.
- **Parity-test stub generation** — Playwright skeletons from detected ids/labels (emits skeletons, doesn't run them).
- **Jet deep-dive** — inventory with actual graphs (already detected in M1; deep analysis comes here).

### 3.6 Out-of-scope reminders (do **not** attempt in this plan)

- Screenshot / visual diff (N2)
- General jQuery migration (N3)
- Webix Jet codemods (N4) — detection only
- Network access of any kind (N5)
- Auto-deleting Webix code (N6) — only marked TODOs
- New dependencies not listed in §16

---

## 4. Acceptance Criteria (operationalized from §18)

Each milestone's exit is measured by its §18 row reproduced here as acceptance gates. A milestone is **DONE** only when all of its row is demonstrably true on a fresh clone, with the verification commands in the per-phase plans.

**M1-finish (from archive §4):**
AC-1 … AC-12 — already enumerated in `archive/dewebix-m1/spec.md` §4. The implementation contract is "satisfy those 12 items"; the phase files here route work to that end.

**M2 (from spec §17 acceptance M2):**
- `analyze blast-radius` CSV matches §8.2 schema.
- L2 fixture's hidden referrer appears with `leaks(registry)` in `relation_path`.
- `analyze layout` resolves skin constants to numeric pixels.
- `analyze proxies` reproduces transform bodies verbatim.
- `brief` emits all ten §8.3 sections.
- `brief`'s first-target pick matches the lowest-file-risk sealed candidate. The L0 "sealed" classification comes from `WX-WRAPPER` (lands in M2 — see `m2-analyzers-brief-explain.md` §2 BLOCKING-4 reconciliation).

**M3 (from spec §17 acceptance M3):**
- `plan` orders the corpus leaf-first with the L3 cluster intact.
- `verify no-webix` exit codes correct.
- SARIF validates against schema.
- Ledger round-trips.
- `verify project` runs configured commands and reports usage delta.

**M4 (from spec §17 acceptance M4):**
- Each codemod's `--dry-run`/`--write` parity holds (printed diff == `--write` result).
- `refactor wrapper` on the L2 fixture refuses without `--force`.
- Contract baseline/post diff is empty on the L0 fixture.

**M5:** no acceptance gate in spec; "stretch" only.

---

## 5. Risks and Constraints

| Risk                                                                              | Impact | Mitigation                                                                                                  |
| --------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| Index schema churn after M2 reads are written                                    | High   | M1 locks §7.1 schema before any reads; M2 only **extends** tables in new migration files (0002-, 0003-…).    |
| Babel parser plugin mismatch on legacy code                                       | Med    | Canonical plugin list in `src/scanners/parser-options.ts`; unparseable files recorded, never crash (§16).     |
| `better-sqlite3` native build pain                                                | Med    | Pin current stable version known to have Node 20/22 prebuilt binaries; CI matrix covers platforms.           |
| Fixture corpus drift vs. recall-audit                                             | Low    | `tests/fixtures/corpus/expected-findings.json` checked in; regenerated only via explicit script + review.   |
| `init` overwriting user config                                                    | High   | Already enforced (test exists); retained in M2+ (none of M2-M4 modify `init`).                              |
| Webix Jet codemod scope creep                                                     | Med    | Stated explicitly out-of-scope (§4 N4); M5 may deep-dive inventory only.                                     |
| Codemod silent destructiveness                                                   | High   | `--dry-run` default; `--write` requires clean file unless `--allow-dirty` (§12); post-write `verify`.       |
| Scope creep across milestones                                                     | High   | Each phase file states "Out of scope" explicitly; reviewer's check on every PR.                               |
| Plan budget exhaustion mid-milestone                                              | Med    | Phases are sized to a single implementer session; if blockers exceed plan, route back to planner.           |
| `better-sqlite3` + `@babel/parser` combination not exercised together in M1 unit tests | Med  | Phase 7 (`tests/integration/store-scan-roundtrip.test.ts`) deliberately exercises end-to-end.               |

## 6. Cross-Cutting Concerns (apply to every phase)

- **Determinism.** No timestamps in `results`. Stable sorts on every list. `generatedAt` only in the envelope. Snapshot tests commit byte-exact JSON.
- **Safety (§16).** No writes outside repo root; respect `.gitignore`; parse failures → skipped files (never fatal); generated files carry `@generated by dewebix <version>` header (introduced in M4 codemods; nowhere before).
- **CLI back-compat.** Every new command is added without removing any existing command. Stubs for unimplemented commands keep returning `E_NOT_IMPLEMENTED_<Milestone>` (the bin already follows this pattern).
- **Config back-compat.** New keys are added with safe defaults; unknown keys remain `E_CONFIG` errors.
- **Index back-compat.** New tables / columns added only via migrations (Phase 3 §3.2); no destructive table changes.
- **Per-phase tests.** Each phase ends green; coverage gates enforced from the moment they apply.
- **Atomic commits.** Each phase lands as multiple atomic commits with conventional prefixes.
- **Spec citations.** Each major decision traces back to the §n it implements; reviewers can audit by section.

---

## 7. References

- `docs/initial-spec.md` — canonical spec; §6 (rules), §7 (architecture), §8 (CLI), §9 (output contracts), §10 (risk), §11 (planning), §12 (codemods), §14 (cookbook), §15 (config), §16 (impl), §17 (acceptance), §18 (milestones).
- `docs/archive/dewebix-m1/spec.md` — frozen M1 acceptance criteria.
- `docs/archive/dewebix-m1/plan.md` — phase dependency graph (used as the model for this plan's dependency graph).
- `docs/archive/dewebix-m1/phase-3..phase-7.md` — concrete task decompositions for M1-finish.
- `package.json` — committed dep set; this plan extends it minimally.
- `src/config/schema.ts`, `src/cli/flags.ts`, `src/bin/dewebix.ts` — implementation contracts to extend, not change.
