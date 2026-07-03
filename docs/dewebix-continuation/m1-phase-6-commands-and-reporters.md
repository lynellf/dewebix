# Phase 6 (M1-finish) — Commands & Reporters

**Goal:** Wire the M1 commands (`sweep`, `inventory`, `doctor`, `cache clear`) to the index + scanners, and stand up the reporters (JSON envelope per §9.1, CSV for `inventory`, table for TTY). Replace the `E_NOT_IMPLEMENTED_M1` stubs in `src/bin/dewebix.ts`.

**Reuses:** `docs/archive/dewebix-m1/phase-6-commands-and-reporters.md` is the canonical work breakdown; this file re-states and adapts.

---

## 0. Assumptions

1. **Reporter outputs** always wrap the JSON envelope from §9.1. CSV/table reuse the envelope's `results` array and the `summary` object.
2. **Existing bin/dewebix.ts stub structure** is preserved — we only swap implementations, not the surface.
3. **Auto-index (`--no-auto-index` flag)** is accepted but a **no-op** in M1 (per archive §3.5: "exits 0; will exit 3 once stale-index logic lands in M2"). Already wired in commander scaffold; we just don't trigger it.
4. **TTY detection** for default format: table on TTY, json otherwise. Use `process.stdout.isTTY`.
5. **Snapshots** under `tests/unit/reporters/__snapshots__/`. PR reviewers eyeball the diff.

---

## 1. Scope

### In — commands

- `src/commands/sweep.ts` — runs scanners → writes index → emits inventory summary. Wired to `commander` `sweep` command.
- `src/commands/inventory.ts` — reads index; emits entity list per `--kind` filter.
- `src/commands/doctor.ts` — checks: Node version ≥ 20; `better-sqlite3` loadable; babel plugins loadable; fixtures parsable; index path writable.
- `src/commands/cache.ts` — `clear` subcommand removes `.dewebix/index.sqlite` and `.dewebix/hash-cache.json`.

### In — reporters

- `src/reporters/envelope.ts` — builds §9.1 JSON envelope (`tool`, `toolVersion`, `schemaVersion`, `command`, `target`, `generatedAt`, `index`, `summary`, `results`, `cursor`, `warnings`).
- `src/reporters/json.ts` — writes JSON envelope to stdout.
- `src/reporters/csv.ts` — flattens `results` per `inventory`'s column schema (per spec §8.2 inventory CSV).
- `src/reporters/table.ts` — text table for TTY; respects `--max-results`, `--fields`, `--full`. Truncates wide columns.
- `src/reporters/format.ts` — picks reporter by `--format` + TTY detection.

### In — bin updates

- `src/bin/dewebix.ts` — replace stub implementations for `sweep`, `inventory`, `doctor`, `cache clear`. Keep stub for all M2+ commands (different error code in M2: `E_NOT_IMPLEMENTED_M2`).

### Tests

- `tests/unit/reporters/{envelope,csv,table,format}.test.ts` — golden JSON, deterministic CSV, column truncation.
- `tests/unit/commands/{sweep,inventory,doctor,cache}.test.ts` — logic.
- `tests/integration/cli/{sweep,inventory,doctor,cache}.test.ts` — exec binary, assert exit code + output shape.

---

## 2. File-level decomposition

```
src/
  commands/
    sweep.ts           builds index end-to-end
    inventory.ts       queries index; emits entity list
    doctor.ts          env sanity
    cache.ts           subcommands: clear
  reporters/
    envelope.ts        JSON envelope builder (§9.1)
    json.ts            write JSON envelope
    csv.ts             CSV writer
    table.ts           text-table writer
    format.ts          format picker
  bin/
    dewebix.ts         REPLACE stubs with real impls for M1 commands
tests/
  unit/
    commands/
      sweep.test.ts
      inventory.test.ts
      doctor.test.ts
      cache.test.ts
    reporters/
      envelope.test.ts
      json.test.ts
      csv.test.ts
      table.test.ts
      format.test.ts
      __snapshots__/
        envelope.basic.json
        inventory.csv
        inventory.table.txt
  integration/
    cli/
      sweep.test.ts
      inventory.test.ts
      doctor.test.ts
      cache.test.ts
```

---

## 3. Acceptance criteria

- [ ] `dewebix sweep` exits 0; populates `.dewebix/index.sqlite`; emits summary (counts per rule).
- [ ] `dewebix inventory --kind view --format json` produces a snapshot-stable envelope (golden under `__snapshots__/`).
- [ ] `dewebix inventory --format csv` produces the §8.2 inventory CSV schema.
- [ ] `dewebix inventory` on TTY defaults to table format (verifiable by forcing TTY mode in test).
- [ ] `dewebix doctor` exits 0 on a healthy env, 2 if `better-sqlite3` cannot load.
- [ ] `dewebix cache clear` removes `.dewebix/index.sqlite` and `.dewebix/hash-cache.json`.
- [ ] All M2+ commands still emit `E_NOT_IMPLEMENTED_M2` (not `E_NOT_IMPLEMENTED_M1`).
- [ ] `dewebix --help --format json` (or `--help` + format plumbing) emits JSON command schemas (§20 second bullet).
- [ ] Two consecutive `sweep` runs on unchanged tree produce byte-identical `findings` and `entities` JSON.
- [ ] `--fields a,b`, `--max-results N`, `--full`, `--quiet`, `-C <dir>`, `--config <path>` all behave per spec.
- [ ] No `any` in reporter exports.

## Verification

```bash
npm test -- --grep commands
npm test -- --grep reporters
npm test -- --grep bin
```

Manual smoke (committed `tests/integration/cli/sweep.test.ts`):

1. Create a temp repo with a few Webix files.
2. Run `dewebix sweep`; assert exit 0 and that `.dewebix/index.sqlite` exists with `meta.schema_version === '1'`.
3. Run `dewebix inventory --kind view`; assert at least one row.
4. Re-run `dewebix sweep`; assert second run's `findings` JSON byte-equal to first.

---

## 4. Tasks

### Task 6.1 — JSON envelope (`§9.1`)

**Description:** Build the envelope in `src/reporters/envelope.ts`. Always include `summary` (small); `results` capped by `--max-results`; `cursor` is null in M1.

**Acceptance:**
- [ ] Envelope has all §9.1 top-level keys.
- [ ] Snapshots committed for at least 3 commands.
- [ ] No timestamps inside `results` (per cross-cutting §6).

**Files touched:** `src/reporters/envelope.ts`, `tests/unit/reporters/envelope.test.ts`.

### Task 6.2 — JSON / CSV / table emitters

**Description:** Three emitters. CSV header order per §8.2 inventory columns. Table: column truncation, alignment, no-color mode.

**Acceptance:**
- [ ] CSV matches the §8.2 inventory schema exactly.
- [ ] Table truncates long strings (default 60 chars; tunable).
- [ ] `--fields` filters columns.
- [ ] `--max-results N` caps rows with a `cursor` token (M1 may emit `null` cursor).

**Files touched:** `src/reporters/{json,csv,table,format}.ts`, tests per emitter.

### Task 6.3 — `sweep` command

**Description:** End-to-end: walk → scan → write to index via repo → emit summary. Honors `--incremental` (uses hash cache).

**Acceptance:**
- [ ] Cold sweep: inserts all files + findings.
- [ ] Incremental: only changed files re-parsed (count visible in summary).
- [ ] Two cold sweeps on unchanged tree produce byte-equal output.

**Files touched:** `src/commands/sweep.ts`, `tests/unit/commands/sweep.test.ts`, `tests/integration/cli/sweep.test.ts`.

### Task 6.4 — `inventory` command

**Description:** Read entities; filter by `--kind`; format via reporter.

**Acceptance:**
- [ ] JSON/CSV/table all stable across runs.
- [ ] `--kind view` matches only `view` entities.

**Files touched:** `src/commands/inventory.ts`, `tests/unit/commands/inventory.test.ts`, `tests/integration/cli/inventory.test.ts`.

### Task 6.5 — `doctor` command

**Description:** Check: node version, sqlite load, babel plugins load, fixtures parse, index dir writable. Each check prints a line + overall result.

**Acceptance:**
- [ ] Exits 0 on healthy env.
- [ ] Exits 2 with actionable message when sqlite fails to load (simulate by setting `LD_LIBRARY_PATH`; CI skipped).

**Files touched:** `src/commands/doctor.ts`, `tests/unit/commands/doctor.test.ts`, `tests/integration/cli/doctor.test.ts`.

### Task 6.6 — `cache clear` subcommand

**Description:** Removes `.dewebix/index.sqlite` and `.dewebix/hash-cache.json`. Idempotent.

**Acceptance:**
- [ ] After run, neither file exists.
- [ ] Run-on-already-clean does not error.

**Files touched:** `src/commands/cache.ts`, `tests/unit/commands/cache.test.ts`, `tests/integration/cli/cache.test.ts`.

### Task 6.7 — Bin integration

**Description:** Wire the four commands in `src/bin/dewebix.ts`. Update stub error code from `E_NOT_IMPLEMENTED_M1` to `E_NOT_IMPLEMENTED_M2` for the M2+ commands.

**Acceptance:**
- [ ] `dewebix --help` lists M1 commands with real descriptions.
- [ ] `dewebix help --format json` emits a JSON schema (per §20).
- [ ] `dewebix sweep`, `inventory`, `doctor`, `cache clear` no longer emit `E_NOT_IMPLEMENTED_M1`.

**Files touched:** `src/bin/dewebix.ts`.

---

## 5. Checkpoint (post-Phase-6)

- [ ] `dewebix sweep` populates the index and exits 0.
- [ ] `dewebix inventory` produces stable output.
- [ ] `dewebix doctor` exits 0 / 2 correctly.
- [ ] `dewebix cache clear` works idempotently.
- [ ] Snapshot tests committed; no silent diff churn.
- [ ] M2+ commands still emit appropriate `E_NOT_IMPLEMENTED_M2` stubs.

## 6. Commit guidance

- Commit 1: `feat(reporters): JSON envelope per §9.1 + envelope tests`.
- Commit 2: `feat(reporters): JSON / CSV / table emitters`.
- Commit 3: `feat(commands): sweep end-to-end (walk + scan + write + summary)`.
- Commit 4: `feat(commands): inventory (entity query by kind)`.
- Commit 5: `feat(commands): doctor (env sanity) + cache clear`.
- Commit 6: `feat(bin): wire M1 commands; update M2+ stubs to E_NOT_IMPLEMENTED_M2`.
