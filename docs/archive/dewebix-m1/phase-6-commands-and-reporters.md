# Phase 6 — Commands & Reporters

**Goal:** Wire the M1 command set (`sweep`, `inventory`, `doctor`, `cache clear`, plus stubs for out-of-scope commands) and the reporter formats (JSON envelope, CSV, table). End state: `dewebix sweep` on the corpus produces deterministic, snapshot-stable output.

## Scope

In:

- `src/reporters/json.ts` — JSON envelope emitter (matches spec §9.1 verbatim). No timestamps inside `results`; `generatedAt` only in envelope.
- `src/reporters/csv.ts` — for `inventory` only in M1; columns follow `spec.md` §3.5.
- `src/reporters/table.ts` — TTY-friendly table; respects `--no-color`.
- `src/reporters/envelope.ts` — shared envelope builder; respects `--max-results`, `--fields`, `--cursor`.
- `src/commands/sweep.ts` — `dewebix sweep [--incremental]`. Runs the pipeline from Phase 5, prints summary table, exits 0/2/3/4 per §9.3.
- `src/commands/inventory.ts` — `dewebix inventory [--kind <kind>]`. Reads from the index, emits per entity-kind detail.
- `src/commands/doctor.ts` — environment sanity: node version, babel parser load, sqlite write test, fixtures parsable (runs against the test corpus dir).
- `src/commands/cache.ts` — `dewebix cache clear` (subcommand style; matches spec §8 entry).
- `src/commands/_stub.ts` — implements a single `notImplementedInM1(name, opts)` helper that emits JSON error envelope `{ "error": { "code": "E_NOT_IMPLEMENTED_M1", ... } }` and exits 2. Used as the responder for every M2/M3/M4 command at the commander registration site.
- `src/util/exit.ts` — small helpers for consistent exit-code handling.
- Wire all of this in `src/bin/dewebix.ts`.

Out:

- `agent-brief.md` (§8.3) — M2.
- SARIF (§9.5) — M3.
- Markdown / table for non-inventory commands — M2/M3.
- `explain` and cookbook rendering — M2.
- Plan output format — M3.

## Acceptance criteria

- [ ] `dewebix --help` lists the M1 command set; out-of-scope commands appear with a `[stub: not implemented in M1]` marker; running them exits 2 with JSON error envelope on stderr (when `--format json` or no-TTY).
- [ ] `dewebix sweep --format json` produces the JSON envelope per §9.1.
- [ ] `dewebix sweep --format csv` is rejected (CSV is not implemented for sweep in M1 — only inventory) with a helpful message. Alternative: emit an empty CSV with `summary,key,value\n` rows. Choose the message approach — commit early.
- [ ] `dewebix sweep --format table` (default on TTY) prints a summary table with rule counts.
- [ ] `dewebix inventory --kind view --format json` works on the corpus.
- [ ] `dewebix inventory --kind view --format csv` produces the columns header.
- [ ] `dewebix doctor` exits 0 in a healthy env, exits 2 with a useful message when `better-sqlite3` cannot load.
- [ ] `dewebix cache clear` removes both `index.sqlite` and `hash-cache.json`; a subsequent `dewebix sweep` rebuilds.
- [ ] `--max-results N` truncates deterministically; `--fields a,b,c` filters JSON/CSV deterministically.
- [ ] `--quiet` suppresses progress output (stderr summary remains).
- [ ] `-C <dir>` works for every command (changes effective cwd).
- [ ] Exit codes align with §9.3.

## Verification

```bash
npm test -- --grep reporters
npm test -- --grep commands
```

Integration smoke (`tests/integration/cli/sweep.test.ts` and `inventory.test.ts`):

```bash
# Run sweep on the corpus
node dist/bin/dewebix.js -C tests/fixtures/corpus/app sweep --format json > /tmp/sweep.json
node dist/bin/dewebix.js -C tests/fixtures/corpus/app sweep --incremental --format table
# Result must be byte-identical (modulo envelope timestamp).

# Inventory
node dist/bin/dewebix.js -C tests/fixtures/corpus/app inventory --kind view --format json > /tmp/inv.json
# Compare to committed snapshot
```

## Tasks

### Task 6.1 — JSON envelope reporter

**Description:** Match §9.1 byte-for-byte. Tolerant of `cursor: null` when no pagination. Validate via snapshot test.

**Acceptance:**
- [ ] Snapshot test asserts byte-exact output for a fixed-input integration scenario.

**Files touched:** `src/reporters/json.ts`, `src/reporters/envelope.ts`, `tests/unit/reporters/json.test.ts`, `tests/unit/reporters/__snapshots__/json.snap` (new).

### Task 6.2 — CSV reporter

**Description:** Header line + comma-separated values; handles `,` and `"` in values per RFC 4180. Only used by `inventory` in M1.

**Acceptance:**
- [ ] Round-trip via papaparse (dev-only) or hand-rolled parser.
- [ ] Snapshot stable.

**Files touched:** `src/reporters/csv.ts`, `tests/unit/reporters/csv.test.ts`, `tests/unit/reporters/__snapshots__/csv.snap`.

### Task 6.3 — Table reporter

**Description:** Plain-text table with column widths computed from data. TTY default; `--no-color` respected.

**Acceptance:**
- [ ] Tests assert deterministic output for a fixed input.

**Files touched:** `src/reporters/table.ts`, `tests/unit/reporters/table.test.ts`, `tests/unit/reporters/__snapshots__/table.snap`.

### Task 6.4 — `sweep` command

**Description:** Wire scanner → rules → index → print summary. Honors `--incremental`. Sets stale-index exit (3) is no-op in M1 (will be added in M2).

**Acceptance:**
- [ ] Exit 0 on success.
- [ ] Exit 2 with `E_CONFIG` on bad config.
- [ ] Exit 4 on internal error.

**Files touched:** `src/commands/sweep.ts`, `tests/integration/cli/sweep.test.ts`.

### Task 6.5 — `inventory` command

**Description:** Reads from index, emits per entity-kind detail with `--kind` filter.

**Acceptance:**
- [ ] `--kind view` returns 1+ rows in the corpus.
- [ ] `--kind nonexistent` returns empty result, no error.

**Files touched:** `src/commands/inventory.ts`, `tests/integration/cli/inventory.test.ts`.

### Task 6.6 — `doctor` command

**Description:** Sanity probes: node version, sqlite write/read, babel parser load, fixtures parsable.

**Acceptance:**
- [ ] Exits 0 healthy.
- [ ] Exits 2 with `E_DOCTOR` and remediation message when a probe fails.

**Files touched:** `src/commands/doctor.ts`, `tests/integration/cli/doctor.test.ts`.

### Task 6.7 — `cache clear` command

**Description:** Removes `.dewebix/index.sqlite` and `.dewebix/hash-cache.json`. Exits 0 if files absent.

**Acceptance:**
- [ ] Idempotent.
- [ ] Doesn't remove `.dewebix/state.json` (deferred; M3 owns it).

**Files touched:** `src/commands/cache.ts`, `tests/integration/cli/cache.test.ts`.

### Task 6.8 — Stub for out-of-scope commands

**Description:** One helper that emits a JSON error envelope and exits 2. Use it for: `brief`, `analyze*`, `graph`, `plan`, `explain`, `inspect`, `suggest`, `refactor*`, `verify*`, `todos`, `mark`, `status`.

**Acceptance:**
- [ ] All 22 deferred commands registered but stubbed.
- [ ] `dewebix help --format json` lists them with a `status: 'stub'` flag.

**Files touched:** `src/commands/_stub.ts`, `src/bin/dewebix.ts`.

### Task 6.9 — Help / command-list introspection

**Description:** `dewebix --help` lists everything; `dewebix help --format json` emits the machine-readable schema (per spec §20).

**Acceptance:**
- [ ] JSON output parses against a committed sample.
- [ ] Snapshot test.

**Files touched:** `src/commands/help.ts` (new), `src/bin/dewebix.ts`, `tests/unit/cli/help.test.ts` (extend).

## Checkpoint (post-Phase-6)

- [ ] All M1 commands functional.
- [ ] All deferred commands stubbed.
- [ ] Snapshots committed and stable.
- [ ] Exit codes align with §9.3.
- [ ] `dewebix sweep --format json` on the corpus produces committed reference JSON.

## Commit guidance

- Commit 1: `feat(reporters): JSON envelope + envelope-builder`.
- Commit 2: `feat(reporters): CSV reporter (RFC-4180)`.
- Commit 3: `feat(reporters): table reporter (TTY default)`.
- Commit 4: `feat(cli): sweep command`.
- Commit 5: `feat(cli): inventory command (kind filter)`.
- Commit 6: `feat(cli): doctor command`.
- Commit 7: `feat(cli): cache clear command`.
- Commit 8: `feat(cli): stub for M2+ commands emitting E_NOT_IMPLEMENTED_M1`.
- Commit 9: `feat(cli): help command with --format json schema`.
