# Phase 4 — Scanner Framework

**Goal:** Stand up the file walker, the parser abstraction (with regex fallback), and the worker pool. By the end, `dewebix sweep` (which we'll properly wire in Phase 6) walks the repo, classifies each file as `parseable-ast` / `parseable-css` / `non-parseable`, and uses the hash cache to skip unchanged files. No rule visitors yet — just the framework.

## Scope

In:

- `src/scanners/walk.ts` — file walker honoring `config.include` / `config.exclude` + `.gitignore` + `config.roots`. Symlink loop protection. Returns absolute paths with repo-relative form precomputed.
- `src/scanners/parser.ts` — wraps `@babel/parser` with canonical plugins per spec §16. Returns either `{ ok: true, ast }` or `{ ok: false, errors }`. Parses JS, JSX, TS, TSX based on extension.
- `src/scanners/css-scanner.ts` — minimal CSS scanner: line-by-line, finds `.webix_*` selectors and `url(...)` and `@import webix/...` (we'll only use the first in M1 — full postcss integration is M2). Returns findings directly (no AST).
- `src/scanners/legacy-scanner.ts` — regex fallback for any file the parser can't handle. Skipped-file recording with reason `'parse-error'`.
- `src/scanners/worker-pool.ts` — small wrapper around `node:worker_threads` with bounded concurrency (default 4). Each worker parses one file at a time; aggregate per-file timing reported.
- `src/scanners/cache-aware.ts` — orchestrates: walk → query hash cache → for each file: re-hash content; if hash matches, skip; else schedule parse/scanner.
- `src/util/paths.ts` — repo-relative path computation, atomic file hash.
- Tests:
  - Walk respects `.gitignore` (e.g., `node_modules/` excluded).
  - Walk respects `include`/`exclude`.
  - Walk handles symlink loops without infinite recursion.
  - Parser returns same AST shape for `.js`, `.jsx`, `.ts`, `.tsx`.
  - Parser fails gracefully on the `legacy/old.min.js`-style fixture.
  - CSS scanner finds `.webix_hcell` but not `.weebix_hcell`.
  - Worker pool distributes work and aggregates timings.
  - Cache-aware: re-running the walk on unchanged tree yields zero new parse calls.

Out (deferred):

- Real rule visitors — Phase 5.
- `enhanced-resolve` for alias resolution — M2.
- Stable-id hashing (lives in `src/util/hashing.ts`, lightly stubbed here, fully used in Phase 5).

## Acceptance criteria

- [ ] Walking the test fixture repo returns the expected file list (committed `expected-file-list.json`).
- [ ] Parse-time per file averages ≤ 5ms on the fixture corpus (perf gate deferred to M2, but measured).
- [ ] A file with intentional parse error is recorded as skipped; sweep does not throw.
- [ ] `.gitignore` is honored: a temp repo with `node_modules/foo.js` and a `.gitignore` listing `node_modules/` produces a walk that omits it.
- [ ] Concurrency limit defaults to 4; tunable via env `DEWEBIX_SCAN_PARALLEL`.
- [ ] Worker pool emits a `summary.skippedCount` for files that match the hash cache (not parsed).
- [ ] Pool never deadlocks even if one worker throws (we catch + record).

## Verification

```bash
npm test -- --grep scanners
```

Manual smoke (committed as `tests/integration/walk.test.ts`):

1. Create a temp repo with: `a.js`, `b.tsx`, `c.css`, `d.min.js` (non-parseable), `e.scss`, plus `node_modules/x.js` and `.gitignore` listing `node_modules/`.
2. Run walker.
3. Assert `d.min.js` is in `skippedFiles` with reason.
4. Assert `node_modules/x.js` is *not* in the file list.
5. Re-run walker; assert zero parse invocations (use a spy on the parser function).

## Tasks

### Task 4.1 — File walker

**Description:** Implement walk with all filters. Use `ignore` npm package (or hand-roll tiny, but `ignore` is fine and authoritative on gitignore semantics).

**Acceptance:**
- [ ] Walks only files matching `include`.
- [ ] Excludes `exclude` patterns.
- [ ] Excludes `.gitignore`-listed paths.
- [ ] Symlink loop safe (max depth or visited inode set).
- [ ] Deterministic order (sorted).

**Files touched:** `src/scanners/walk.ts`, `tests/unit/scanners/walk.test.ts`, `tests/integration/walk.test.ts`, `src/util/paths.ts`.

### Task 4.2 — Parser abstraction

**Description:** One module takes an absolute path + raw content; returns AST or error. Canonical babel plugins: jsx, typescript, classProperties, decorators-legacy, dynamicImport, optionalChaining, nullishCoalescingOperator, objectRestSpread, asyncGenerators (per spec §16, sensibly conservative).

**Acceptance:**
- [ ] Parser succeeds on the fixture corpus JS/TS files.
- [ ] Parser fails on `legacy/old.min.js`; error captured.
- [ ] Plugin choices tested with a fixture file using TS-only syntax.

**Files touched:** `src/scanners/parser.ts`, `src/scanners/parser-options.ts`, `tests/unit/scanners/parser.test.ts`.

### Task 4.3 — CSS / legacy scanners

**Description:** Two narrow scanners. CSS scanner emits raw findings (rule WX-CSS-SELECTOR lives in Phase 5; Phase 4 only emits scaffold findings with `confidence: "low"` and a `pending-rule` marker). Legacy scanner is regex-based for non-parseable JS.

**Acceptance:**
- [ ] CSS scanner finds `.webix_hcell` but not `.weebix_hcell`.
- [ ] Legacy scanner emits `parse-error` skipped-files record for non-parseable files.
- [ ] Both produce deterministic output for fixed input.

**Files touched:** `src/scanners/css-scanner.ts`, `src/scanners/legacy-scanner.ts`, `tests/unit/scanners/css-scanner.test.ts`, `tests/unit/scanners/legacy-scanner.test.ts`.

### Task 4.4 — Worker pool

**Description:** `node:worker_threads`-based bounded pool. Each worker accepts one file at a time. Errors caught and surfaced as `{ file, error }` records rather than crashing.

**Acceptance:**
- [ ] Pool size tunable via env.
- [ ] Errors don't crash the pool.
- [ ] Pool emits a summary of work distribution.

**Files touched:** `src/scanners/worker-pool.ts`, `tests/unit/scanners/worker-pool.test.ts`.

### Task 4.5 — Cache-aware orchestration

**Description:** Glue layer. Wire walk → cache check → parse/scanner dispatch → skip-record aggregation.

**Acceptance:**
- [ ] Re-running on unchanged tree skips all files.
- [ ] A single-file edit invalidates that file only.

**Files touched:** `src/scanners/cache-aware.ts`, `tests/integration/cache-aware.test.ts`.

### Task 4.6 — Stable-id hash utility (skeleton)

**Description:** `src/util/hashing.ts` exporting `findingIdHash(rule, astPath, entityId)` implementing §9.4 formula. Phase 5 wires it to actually emit IDs.

**Acceptance:**
- [ ] Same inputs produce same hash byte-for-byte.
- [ ] Line numbers change → same hash (per §9.4 design).
- [ ] File path change → different hash (documented behavior).

**Files touched:** `src/util/hashing.ts`, `tests/unit/util/hashing.test.ts`.

## Checkpoint (post-Phase-4)

- [ ] `npm test --grep scanners` green.
- [ ] Walking the corpus produces the committed expected-file-list byte-equal.
- [ ] Parser fails gracefully on the bad fixture.
- [ ] Worker pool does not deadlock.
- [ ] Cache-aware re-run skips all files.
- [ ] Stable-id hash utility in place.

## Commit guidance

- Commit 1: `feat(scanners): file walker honoring include/exclude/.gitignore`.
- Commit 2: `feat(scanners): @babel/parser abstraction + plugin set`.
- Commit 3: `feat(scanners): CSS + legacy scanners with deterministic output`.
- Commit 4: `feat(scanners): bounded worker-thread pool`.
- Commit 5: `feat(scanners): cache-aware orchestration (hash-cache aware)`.
- Commit 6: `feat(util): stable finding-id hash per §9.4`.
