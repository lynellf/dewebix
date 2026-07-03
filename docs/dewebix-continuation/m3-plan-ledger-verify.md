# Milestone M3 — Plan, Ledger, Verify, SARIF

**Goal:** Land the M3 row of `docs/initial-spec.md` §18. After this milestone: `dewebix plan` (topological ordering + waves), the migration ledger (`.dewebix/state.json`), the `verify` family (`no-webix`, `contract`, `project`), and SARIF output.

---

## 0. Prerequisites

- ✅ M2-DONE confirmed: analyzers, brief, risk model, file roll-up, cookbook v1 all live.

---

## 1. Assumptions

1. **Ledger file = JSON**, committed at `.dewebix/state.json` per spec §13. Plain JSON so agents and humans can review diffs.
2. **Graph queries** reuse M2's `src/graph/` module.
3. **SARIF 2.1.0** is the target schema; `sweep` and `verify no-webix` ship `--format sarif`.
4. **No new deps**; SARIF is JSON, written by hand.
5. **Plan + ledger are independent** of `verify`; we may split the phase work into two commits but the planning here is one file because the integration tests need both.

---

## 2. Scope

### In — `plan` command

- Topological order over typed graph.
- L3 wrappers co-wave'd with entangled collections/proxies (§6.2 cluster rule).
- Wave 0 for cross-cutting prerequisites: `$$` shim, theme tokens file, shared proxy modules used by ≥ N units.
- Cycles reported as clusters with a "break cycle via shim first" note.
- `--waves` flag: print waves as a checklist (md) or detail (json).
- `--strategy strangler` flag: annotate wave ordering with coarse phase labels (§11).
- `--unit <entity>` flag: focus the plan on the migration unit.
- Cycle detection: Tarjan's SCC algorithm. Report mutual-`$$` reach-ins.

### In — ledger

- `.dewebix/state.json` schema:
  ```json
  {
    "planHash": "sha256-of-plan",
    "toolVersion": "1.0.0",
    "schemaVersion": 1,
    "entities": {
      "<entity_id>": {
        "status": "pending|in-progress|migrated|verified|blocked|deferred",
        "updatedAt": "iso8601",
        "by": "<author/agent>",
        "notes": "free-text",
        "remainingRisks": ["risk-token-list"]
      }
    },
    "log": [
      { "ts": "iso8601", "event": "verify|sweep|mark|plan-refresh", "details": { ... } }
    ]
  }
  ```
- Plain JSON; no DB.
- `planHash` mismatch → `status` warns with "stale plan — run `plan --refresh`".
- `status` recomputes coverage % per wave.

### In — `mark`, `status`, `todos`

- `mark <entity> --status <s> [--notes ...]` updates one entity.
- `status` emits ledger summary, coverage %, suggested next unit.
- `todos [path…]` lists structured `DEWEBIX-TODO[RULE]` markers left by scaffolds (works even if no scaffolds have run yet — empty output).

### In — `verify` family

- `verify no-webix <path…> [--allow <ruleId,…>]`:
  - Default: parse the path glob; assert each rule's findings count is 0.
  - `--allow`: comma-separated rule IDs.
  - Exit codes: 0 = clean; 1 = violations; 2 = usage error.
  - SARIF option.
- `verify contract <wrapper> [--baseline <file>]`:
  - Read wrapper entity config in index; emit prop+callback signature as JSON.
  - If `--baseline`: compare current to baseline; exit 1 if drift.
  - If no baseline: write to `--baseline <file>` (creating if absent).
- `verify project`:
  - Run `verify.typecheckCommand`, `verify.lintCommand`, `verify.testCommand` if set.
  - Report Webix-usage delta since last scan.
  - Each command is optional — skipped commands are not failed.

### In — SARIF 2.1.0 emitter

- `src/reporters/sarif.ts`.
- Emits SARIF for `sweep` and `verify no-webix`.
- Validates against schema 2.1.0 via fixture test.

---

## 3. File-level decomposition

```
src/
  plan/
    plan.ts            # topological order; wave clustering; cycle detection
    waves.ts           # wave assignment (L3 co-wave; wave-0 prereqs)
    strategies.ts      # strangler strategy annotations
    topo.ts            # Kahn + Tarjan helpers
  ledger/
    ledger.ts          # read/write .dewebix/state.json
    schema.ts          # typed shape
    status.ts          # coverage computation
  commands/
    plan.ts
    mark.ts
    status.ts
    todos.ts
    verify.ts          # subcommands: no-webix, contract, project
  reporters/
    sarif.ts
  risk/
    (extends)          # remainingRisks surfaced from §10.1
tests/
  unit/
    plan/{plan,topo,waves,strategies}.test.ts
    ledger/{ledger,schema,status}.test.ts
    commands/{plan,mark,status,todos,verify}.test.ts
    reporters/sarif.test.ts
  integration/
    plan-corpus.test.ts          # topological ordering; L3 cluster intact
    ledger-roundtrip.test.ts     # write → read → equal
    sarif-validates.test.ts      # against schema 2.1.0 fixture
    verify-no-webix-exit.test.ts # 0/1/2 codes correct
    verify-contract-baseline.test.ts  # snapshot/diff round-trip
tests/
  fixtures/
    schema/
      sarif-2.1.0.schema.json    # for SARIF validation test
```

---

## 4. Acceptance criteria (verbatim §17 acceptance M3)

- [ ] `plan` orders the corpus leaf-first with the L3 cluster intact.
- [ ] `verify no-webix` exit codes correct (`0/1/2`).
- [ ] SARIF validates against schema 2.1.0.
- [ ] Ledger round-trips (write → read → equal).
- [ ] `verify project` runs configured commands and reports usage delta.
- [ ] `mark` updates ledger; `status` shows coverage; `todos` lists markers.
- [ ] Cycle in mutual `$$` reach-ins is reported as a cluster with a shim-first note.
- [ ] Wave 0 includes prerequisites (e.g., `$$` shim) when present in the corpus.

## Verification

```bash
npm test -- --grep plan
npm test -- --grep ledger
npm test -- --grep verify
npm test -- --grep sarif
```

Manual smoke (`tests/integration/...`):

1. Plan the corpus → assert L3 cluster lands in same wave as its data partners.
2. Mark a small entity `migrated`; `status` reports the change.
3. `verify no-webix` on a clean path → 0; introduce a WX-IMPORT into the path → 1; usage error → 2.
4. `verify contract` first run writes baseline; second run is identical (exit 0); modify the wrapper config → drift (exit 1).
5. `sweep --format sarif` on corpus → parses against SARIF 2.1.0 schema.

---

## 5. Tasks

### Task M3.1 — Topological sorting + cycles

**Description:** `src/plan/topo.ts` exports `topoSort(relations)`, `findCycles(relations)`. Tested with a small fixture (cyclic graph → cycle cluster; acyclic → topological order).

**Acceptance:**
- [ ] Acyclic graph → deterministic topo order.
- [ ] Cyclic graph → cycle cluster reported with members.

**Files touched:** `src/plan/topo.ts`, `tests/unit/plan/topo.test.ts`.

### Task M3.2 — Wave assignment

**Description:** `src/plan/waves.ts` assigns waves respecting L3 co-wave + wave-0 prerequisites. Wave 0 includes: `$$` shim, theme tokens file, shared proxy modules used by ≥ N units.

**Acceptance:**
- [ ] L3 fixtures cluster correctly.
- [ ] Wave 0 includes prereqs when present.

**Files touched:** `src/plan/waves.ts`, `tests/unit/plan/waves.test.ts`.

### Task M3.3 — `plan` command

**Description:** `src/commands/plan.ts`. `--waves`, `--strategy strangler`, `--unit <entity>` flags. JSON output + `--output-format md` checklist.

**Acceptance:**
- [ ] Each unit has `steps` and `acceptance`.
- [ ] High-coupling files (L2/L3, proto-lifecycle, global skin) appear in "do not start here".

**Files touched:** `src/plan/plan.ts`, `src/commands/plan.ts`, `tests/integration/plan-corpus.test.ts`.

### Task M3.4 — Ledger schema + read/write

**Description:** JSON-only ledger per §13. Forward-compat unknown keys.

**Acceptance:**
- [ ] Round-trip.
- [ ] Plain JSON (humans/agents read it).

**Files touched:** `src/ledger/{ledger,schema}.ts`, `tests/unit/ledger/...test.ts`, `tests/integration/ledger-roundtrip.test.ts`.

### Task M3.5 — `mark` / `status` / `todos`

**Description:** Three commands. `mark` writes one entity status; `status` emits coverage + suggested next unit; `todos` lists `DEWEBIX-TODO[...]` markers.

**Acceptance:**
- [ ] `mark` idempotent on same status.
- [ ] `status` computes coverage % correctly.
- [ ] `todos` scans files for marker regex.

**Files touched:** `src/commands/{mark,status,todos}.ts`, tests.

### Task M3.6 — `verify no-webix`

**Description:** Walks paths, asserts each rule's findings count is zero (after `--allow` filtering). Exit codes 0/1/2.

**Acceptance:**
- [ ] Returns 0 on a clean path.
- [ ] Returns 1 when a violation exists.
- [ ] Returns 2 on usage error.
- [ ] SARIF option works.

**Files touched:** `src/commands/verify.ts`, `tests/integration/verify-no-webix-exit.test.ts`.

### Task M3.7 — `verify contract`

**Description:** Snapshot/diff wrapper external API.

**Acceptance:**
- [ ] First run writes baseline.
- [ ] Second run on identical wrapper exits 0.
- [ ] Drift (changed prop) exits 1 with diff.

**Files touched:** `src/commands/verify.ts`, `tests/integration/verify-contract-baseline.test.ts`.

### Task M3.8 — `verify project`

**Description:** Runs configured `verify.*Command` from config. Reports Webix-usage delta since last scan (from ledger or last sweep log). Skipped commands are not failed.

**Acceptance:**
- [ ] All configured commands run.
- [ ] Absent commands are skipped silently.
- [ ] Usage delta is part of the output.

**Files touched:** `src/commands/verify.ts`, tests.

### Task M3.9 — SARIF 2.1.0 emitter

**Description:** Hand-written. `run.tool.driver.rules` from §6.1 catalog. Validated against fixture schema.

**Acceptance:**
- [ ] Output parses against schema.
- [ ] Snapshots for `sweep` and `verify no-webix`.

**Files touched:** `src/reporters/sarif.ts`, `tests/unit/reporters/sarif.test.ts`, `tests/integration/sarif-validates.test.ts`.

### Task M3.10 — Bin integration

**Description:** Wire all M3 commands. Update stub codes to `E_NOT_IMPLEMENTED_M4` for M4+.

**Acceptance:**
- [ ] All M3 commands run.
- [ ] M4+ stubs emit `E_NOT_IMPLEMENTED_M4`.

**Files touched:** `src/bin/dewebix.ts`.

---

## 6. Checkpoint (post-M3)

- [ ] `plan` orders corpus correctly.
- [ ] `mark`, `status`, `todos` work.
- [ ] Ledger round-trips.
- [ ] `verify` family exits correct codes.
- [ ] SARIF output validates against schema.
- [ ] No M2 regressions.

## 7. Commit guidance

- Commit 1: `feat(plan): topo sort + cycle detection (Tarjan)`.
- Commit 2: `feat(plan): wave assignment (L3 cluster + wave-0 prereqs)`.
- Commit 3: `feat(plan): plan command + strategies (strangler)`.
- Commit 4: `feat(ledger): schema + JSON read/write`.
- Commit 5: `feat(commands): mark, status, todos`.
- Commit 6: `feat(verify): no-webix (gating + SARIF option)`.
- Commit 7: `feat(verify): contract baseline + diff`.
- Commit 8: `feat(verify): project (configured commands + usage delta)`.
- Commit 9: `feat(reporters): SARIF 2.1.0 emitter`.
- Commit 10: `feat(bin): wire M3 commands; M4+ stubs emit E_NOT_IMPLEMENTED_M4`.

---

## 8. M3-DONE Concluding Checks

- [ ] Tag `m3-complete` cut.
- [ ] `dewebix plan --waves`, `dewebix mark`, `dewebix verify no-webix`, `dewebix sweep --format sarif` all exit 0. Note: the plan command uses `--output-format` instead of `--format` to avoid conflict with the global `--format` option.
- [ ] Hand off to M4 phase (`m4-codemods.md`).
