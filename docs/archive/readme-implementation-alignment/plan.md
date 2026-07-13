# Plan — Align the README with the Current Implementation

## Status

Planning artifact only. This document does not authorize implementation of
missing product features, release publication, or changes outside the README
documentation surface and its drift checks.

## Source of truth

This plan reconciles three distinct authorities:

1. [`docs/archive/readme-expansion/initial-spec.md`](../archive/readme-expansion/initial-spec.md)
   defines the intended target-state product and explains the concepts that the
   README should teach.
2. The current command tree, command implementations, configuration defaults,
   and tests define what the package actually does today.
3. `README.md` is the user-facing executable contract and must describe only
   behavior that a user can currently invoke, while clearly labeling target
   behavior as planned or partial.

When these disagree, the implementation wins for present-tense README claims.
The archived specification remains the roadmap and conceptual reference; it is
not evidence that a command or output contract has shipped.

## Objective

Revise `README.md` so that a new user can install the package, run every
documented example, understand the current index and entity model, and identify
partial or deferred functionality without reading source code. Preserve the
useful motivation and Webix-to-React migration concepts from the initial spec,
but separate them from unimplemented target-state promises.

## Non-goals

- Do not implement `doctor`, `cache clear`, `inspect`, `suggest`, `cookbook`,
  recipe-based `explain`, automatic index orchestration, or missing reporters.
- Do not change command names, flags, output schemas, entity identifiers, exit
  codes, or codemod behavior merely to make the existing README true.
- Do not rewrite the archived initial spec; it is historical target-state
  context.
- Do not alter package versions, changelog entries, lockfiles, or publishing
  state as part of this plan.
- Do not claim that a passing unit test proves a broader output contract that
  the CLI does not expose.

## Investigation summary

The original README expansion was approved against the initial specification,
not against a complete runtime implementation. Its purpose, architecture,
command surface, and canonical loop therefore mix three categories:

- behavior implemented and verified now;
- behavior implemented only in a narrower or differently named form; and
- target behavior that remains a stub or placeholder.

The README's Milestone Status table acknowledges some gaps, but earlier
sections still present those gaps as available. This is especially risky in the
Quick Start, Command Reference, and Canonical Agent Loop, where users reasonably
expect examples to be executable.

## Current alignment matrix

| README area | Current implementation evidence | Required documentation treatment |
| --- | --- | --- |
| Installation | `pnpm-lock.yaml` reflects `sql.js`; `package-lock.json` is stale and still describes `better-sqlite3` | Use pnpm exclusively in Quick Start and development commands; do not direct users to `npm install` |
| Entity identifiers | `inventory` returns numeric database IDs and only selected finding kinds are materialized as entities | Describe numeric IDs as the current reliable CLI input; present human-readable IDs from spec §7.1 as target-state |
| Index lifecycle | `--no-auto-index` is registered, but commands open the existing index directly and return `E_NO_INDEX` when absent | Remove the implemented-orchestrator claim; tell users to run `sweep` explicitly |
| `inventory` | Emits JSON from `listInventory`; no CSV/table reporter is applied | Document JSON output only and list the supported `--kind` filter |
| `brief` | Emits a compact JSON orientation object to stdout | Replace the `agent-brief.md` narrative claim with the actual JSON contract |
| Graph | Implemented as `dewebix analyze graph`; root `dewebix graph` is a stub | Document only `dewebix analyze graph` and its real flags |
| `explain` | Known rule IDs return short JSON descriptions; findings and recipes fail | Mark as partial and remove recipe examples from the executable loop |
| Deferred root commands | `doctor`, `cache clear`, `inspect`, `suggest`, and `cookbook` return not-implemented errors | Move to a clearly labeled Deferred/Target-State section; do not include in Quick Start |
| Planning | `plan` reads indexed numeric entities and supports waves, strategy, unit, output format, ledger refresh, and a testing override | Document the actual flags and JSON/Markdown output without promising richer dossiers |
| Refactors | `ids` and `template` require path arguments; all codemods default to dry-run unless `--write` is given | Correct signatures and make dry-run/write behavior explicit |
| Wrapper gating | `refactor wrapper` gates on caller-provided `--level`; default is `unknown` | Do not imply automatic leakage classification is always applied |
| Contract verification | Produces a baseline with empty `props` and `callbacks`; it is explicitly a simplified M3 baseline | Label as baseline scaffolding, not full external-contract discovery |
| Project verification | Runs configured commands but emits a placeholder Webix-usage delta | State that command execution works and usage-delta reporting is not implemented |
| Formats and pagination | Global CLI advertises `json`, `csv`, and `table`; commands vary in what they honor; no `--cursor` exists | Document formats per command, remove global `md`/`sarif` and cursor promises |
| Exit codes | Runtime uses codes beyond the README table, including `5` for a missing index and `6` in analyzer paths | Build the table from actual command code and include every currently emitted code |
| M5 help | Runtime provides `help-json`, not `help --format json` | Correct the milestone wording and command example |
| Generated metadata | Codemod manifests/helpers still contain hard-coded `0.1.0` strings | Record as a separate implementation defect; do not describe generated output as version-aligned |

## Documentation design

The revised README should have two explicit layers:

### Current capabilities

Everything in Quick Start, Command Reference, and Canonical Workflow must be
executable against the current built CLI. Present tense is reserved for this
layer.

### Target-state roadmap

Concepts and commands retained from the initial spec but not yet delivered
belong in a compact roadmap section. Each item must say `partial`, `deferred`,
or `target-state` and link to the relevant initial-spec section. The roadmap
must not duplicate full speculative command documentation.

This split preserves the initial spec's product direction without making the
README misleading.

## Phase 1 — Establish a runtime-derived command inventory

Create a review worksheet from the built CLI before editing prose. This is the
baseline against which all README examples are checked.

### Tasks

- [ ] Build the CLI with `pnpm run build`.
- [ ] Capture `dewebix --help` and help output for every registered command and
  subcommand referenced by the README.
- [ ] Classify each command as `implemented`, `partial`, `experimental`, or
  `stub` by reading its action body and relevant tests—not by its registration
  alone.
- [ ] Record required positional arguments, local flags, output shape, and exit
  codes.
- [ ] Identify global flags that are registered but unused or inconsistently
  honored.

### Acceptance criteria

- Every command in the README maps to one real runtime command or is explicitly
  classified as deferred.
- Root `graph` and `analyze graph` are not conflated.
- `explain`, `verify contract`, and `verify project` are classified as partial.
- The worksheet captures codes `0` through `6` wherever they are emitted.

### Verification

```bash
pnpm run build
node dist/bin/dewebix.js --help
node dist/bin/dewebix.js analyze --help
node dist/bin/dewebix.js refactor --help
node dist/bin/dewebix.js verify --help
```

## Phase 2 — Correct installation, configuration, and core concepts

Bring the first half of the README into line with the current package and data
model while retaining the initial spec's motivation.

### Tasks

- [ ] Replace the npm Quick Start with pnpm install/build/test and a compiled
  CLI smoke command.
- [ ] Explain that `.dewebix/index.db` must currently be created/refreshed by an
  explicit `dewebix sweep`.
- [ ] Remove the implemented auto-sweep/staleness-manager claim and label it as
  target-state behavior from initial spec §7.
- [ ] Rewrite entity language around the numeric IDs currently returned by
  `inventory`; retain human-readable IDs as a roadmap item.
- [ ] Narrow the claim that all commands query the index without parsing source
  to the commands for which that is true.
- [ ] Update configuration defaults from `src/config/defaults.ts`, including
  style globs, exclusions, and known wrapper names.
- [ ] Clearly distinguish supported configuration fields from behavior that is
  accepted by the schema but not fully consumed by every command.

### Acceptance criteria

- A clean pnpm install/build path is the only documented install path.
- No present-tense architecture claim depends on a nonexistent orchestrator.
- Entity examples match values users see in current `inventory` output.
- The documented default configuration is byte-for-byte compatible with
  `dewebix init` output, apart from the managed comment header and formatting.

### Verification

```bash
pnpm install --frozen-lockfile
pnpm run build
tmpdir="$(mktemp -d)"
node dist/bin/dewebix.js --cwd "$tmpdir" init
```

Manually compare the generated config with the README example. Remove the
temporary directory after inspection.

## Phase 3 — Replace the command reference with an executable contract

Rewrite command documentation from runtime evidence, preserving the conceptual
grouping from initial spec §8 but not its unimplemented promises.

### Tasks

- [ ] Document implemented index commands and move `doctor`/`cache clear` into
  the deferred section.
- [ ] Correct analysis command names and flags, especially `analyze graph`,
  `analyze risk`, and experimental `analyze jet`.
- [ ] Describe `brief` as JSON orientation output.
- [ ] Describe known-rule `explain` behavior and explicitly state that finding
  context and recipes are deferred.
- [ ] Remove `inspect`, `suggest`, and `cookbook` from the executable reference.
- [ ] Correct refactor positional arguments and document default dry-run plus
  the `--write` mutation boundary.
- [ ] Describe the simplified verification behavior without claiming complete
  contract inference or usage-delta tracking.
- [ ] Replace the global-format table with per-command format notes.
- [ ] Remove nonexistent cursor pagination.
- [ ] Correct the exit-code table from runtime evidence.

### Acceptance criteria

- Every documented invocation reaches a non-stub command when given valid
  prerequisites and arguments.
- Required path arguments for `refactor ids` and `refactor template` are shown.
- No command is said to emit Markdown, CSV, table, SARIF, or pagination unless
  its current action actually does so.
- Mutation-capable commands state whether they default to dry-run and how to
  opt into writes.

### Verification

Run every `dewebix ...` line in the Command Reference as either:

1. a help-level syntax check, or
2. an integration smoke test against a temporary fixture initialized and swept
   by the compiled CLI.

Any example that cannot be exercised safely must be clearly marked as
pseudocode and kept outside the executable Quick Start and Canonical Workflow.

## Phase 4 — Rebuild the canonical workflow and status section

Replace the target-state agent loop with a workflow that succeeds today, then
preserve the remaining initial-spec vision as an honest roadmap.

### Tasks

- [ ] Build the workflow around `init → sweep → inventory → brief → plan`.
- [ ] Use numeric IDs obtained from `inventory` in analyzer examples.
- [ ] Remove recipe-based `explain` from the current workflow.
- [ ] Use refactor commands with their required path arguments and show the
  dry-run before `--write`.
- [ ] Explain the limitations of contract/project verification adjacent to the
  workflow rather than only in the milestone table.
- [ ] Replace milestone `Done` labels when the described acceptance contract is
  only partial.
- [ ] Correct `help --format json` to `help-json`.
- [ ] Add a short target-state list linking to initial spec §§7–8, 12, and 14
  for orchestrator, human-readable IDs, deferred commands, and cookbook work.

### Acceptance criteria

- The canonical workflow can be executed end-to-end on the corpus fixture.
- No workflow step invokes a stub or relies on a feature classified as partial
  without an inline limitation.
- The status table agrees with both command help and command bodies.
- Target-state links preserve product intent without presenting roadmap work as
  shipped.

### Verification

```bash
pnpm run build
node dist/bin/dewebix.js --cwd tests/fixtures/corpus init
node dist/bin/dewebix.js --cwd tests/fixtures/corpus sweep
node dist/bin/dewebix.js --cwd tests/fixtures/corpus inventory
node dist/bin/dewebix.js --cwd tests/fixtures/corpus brief
node dist/bin/dewebix.js --cwd tests/fixtures/corpus plan --waves
```

Use a copied temporary fixture if these commands would modify a tracked corpus
directory.

## Phase 5 — Add focused README drift prevention

Add a small, deterministic check rather than attempting to generate the entire
README from code.

### Tasks

- [ ] Add a test or script that extracts commands from marked executable README
  code blocks and asserts that each root command/subcommand exists in
  `help-json` or the Commander command tree.
- [ ] Maintain an explicit deny-list for stub commands so they cannot enter the
  executable reference or canonical workflow.
- [ ] Assert that README installation commands use pnpm while pnpm is the
  authoritative lockfile.
- [ ] Assert that documented global flags exist; keep output-format assertions
  scoped per command.
- [ ] Add the drift check to the existing test command only if it is fast and
  deterministic; otherwise expose a dedicated `check:readme` script and record
  it in contributor/release verification.

### Acceptance criteria

- Renaming or removing a documented command causes a focused failing check.
- Adding a stub command to an executable README block causes a focused failing
  check.
- Prose and roadmap snippets are not accidentally parsed as executable
  contracts.
- The check runs without network access and does not modify the repository.

### Suggested files

- `scripts/check-readme-commands.mjs` — command extraction and comparison.
- `tests/unit/docs/readme-commands.test.ts` — optional Vitest wrapper if the
  repository prefers test-runner integration.
- `package.json` — optional `check:readme` script only.

Choose either the standalone script or the Vitest test unless a thin wrapper
materially improves local and CI ergonomics. Do not duplicate the parsing logic.

### Verification

```bash
pnpm run build
pnpm run check:readme
pnpm run test
```

If the check is integrated directly into Vitest, omit `check:readme` and run the
targeted test plus the full suite.

## Implementation order

```text
Runtime inventory
      │
      ├──▶ Installation/config/core concepts
      │
      └──▶ Executable command reference
                    │
                    └──▶ Canonical workflow + status
                                      │
                                      └──▶ Drift-prevention check
```

Phases 2 and 3 can be drafted independently after Phase 1, but they should land
in one README revision so terminology and command classifications remain
consistent. Phase 4 depends on the final command reference. Phase 5 depends on
stable executable-block markers introduced during the README edit.

## File map

Expected implementation surface:

```text
README.md                                      # rewrite current-vs-target claims
scripts/check-readme-commands.mjs              # optional drift check
tests/unit/docs/readme-commands.test.ts         # alternative to standalone-only check
package.json                                   # optional check:readme script
docs/archive/readme-expansion/initial-spec.md   # read-only target-state reference
```

The implementation should normally touch no application source files. If the
audit uncovers a small CLI help bug, record it as follow-up work rather than
expanding this documentation-alignment change.

## Verification ladder

1. `pnpm exec prettier --check README.md docs/readme-implementation-alignment/plan.md`
2. Run the focused README command-drift check.
3. `pnpm run build`
4. `pnpm run test`
5. Execute the revised Quick Start and Canonical Workflow against a temporary
   fixture.
6. `pnpm pack --dry-run` and inspect that the revised README is included.
7. `git diff --check`

Repository-wide lint and format failures that predate this work must be reported
separately rather than silently repaired in a README-alignment change.

## Final exit conditions

- The README preserves the initial spec's motivation, risk model, and product
  direction without presenting target-state behavior as shipped.
- Every current-capability command example is executable and accurately
  describes required arguments, outputs, mutation behavior, and limitations.
- Stub and partial commands are visibly classified before a user attempts them.
- Quick Start uses the authoritative pnpm workflow.
- The architecture section describes explicit sweep/index behavior rather than
  a nonexistent auto-sweep orchestrator.
- The canonical workflow succeeds on a temporary fixture.
- A focused, deterministic check protects the executable command inventory from
  future drift.
- No product functionality, package version, changelog entry, tag, or publish
  state changes as part of the README-alignment implementation.

## Follow-up implementation backlog discovered by this plan

These are deliberately outside the README correction but should remain visible
as product work derived from the initial spec:

1. Implement index staleness detection and automatic incremental sweep, then
   activate the `--no-auto-index` contract and exit code `3`.
2. Normalize human-readable entity IDs across sweep, inventory, analyzers,
   planning, ledger, and refactors.
3. Implement narrative `agent-brief.md` generation.
4. Complete finding-aware and recipe-based `explain` plus cookbook content.
5. Implement or remove the root stubs for `doctor`, `cache clear`, `inspect`,
   `suggest`, and `cookbook`.
6. Unify reporter behavior and global format/pagination flags.
7. Replace simplified contract and usage-delta verification with index-backed
   implementations.
8. Remove hard-coded `0.1.0` generator metadata in favor of the package version.
9. Resolve the stale `package-lock.json` so npm cannot install an obsolete
   dependency graph if npm support is intentionally retained.

Each follow-up should receive its own spec or implementation plan. None is a
prerequisite for making the README truthful now.
