# Phase 4 (M1-finish) — Scanner Framework

**Goal:** Stand up the file walker, the parser abstraction (with regex fallback), and the worker pool. By the end, scanning walks a repo, classifies each file as `parseable-ast` / `parseable-css` / `non-parseable`, and uses the hash cache to skip unchanged files. No rule visitors yet — just the framework.

**Reuses:** `docs/archive/dewebix-m1/phase-4-scanner-framework.md` is the canonical work breakdown; this file re-states it with current build state.

---

## 0. Assumptions

1. **`@babel/parser` + `@babel/traverse`** for AST work (per spec §16). Canonical plugins pinned in `src/scanners/parser-options.ts`.
2. **`ignore` package** (authoritative gitignore semantics) for `.gitignore` honoring. `picomatch` for `include`/`exclude` globs.
3. **`node:worker_threads`-based pool** with bounded concurrency (default 4; tunable via `DEWEBIX_SCAN_PARALLEL`).
4. **No rule visitors yet.** Output is just per-file classification + parse errors; rules come in Phase 5.
5. **Stable IDs done in this phase** (`src/util/hashing.ts`) per §9.4 formula, even though Phase 5 is the first consumer.
6. **Performance gating deferred** to M2. M1 ships correctness.

---

## 1. Scope

### In

- `src/scanners/walk.ts` — file walker honoring `config.include`/`config.exclude` + `.gitignore` + `config.roots`. Symlink loop protection (visited-inode set). Returns absolute + repo-relative paths sorted deterministically.
- `src/scanners/parser.ts` + `src/scanners/parser-options.ts` — wraps `@babel/parser` with canonical plugins per spec §16. Returns `{ ok: true, ast }` or `{ ok: false, errors }`. Dispatches by extension (`.js`, `.jsx`, `.ts`, `.tsx`).
- `src/scanners/css-scanner.ts` — minimal CSS scanner: line-by-line finds `.webix_*` selectors. Returns a stub finding shape `confidence: 'low'` with `pending-rule` marker; Phase 5 promotes it to WX-CSS-SELECTOR.
- `src/scanners/legacy-scanner.ts` — regex fallback. Marks files with reason `'parse-error'`. No findings in M1; just classification.
- `src/scanners/worker-pool.ts` — `node:worker_threads`-based bounded pool; default size 4; aggregate per-file timing.
- `src/scanners/cache-aware.ts` — orchestrator: walk → hash check → for each changed file: dispatch to parser or regex fallback. Returns summary `{ scanned, skipped, parseErrors }`.
- `src/util/paths.ts` — repo-relative path computation; atomic file hash (`crypto.createHash('sha256')`).
- `src/util/hashing.ts` — `findingIdHash(rule, astPath, entityId)` per §9.4. (Line numbers excluded; verified via test.)
- **Tests:**
  - Walk respects `.gitignore`.
  - Walk respects `include`/`exclude`.
  - Walk handles symlink loops without infinite recursion.
  - Parser returns parseable AST for `.js`, `.jsx`, `.ts`, `.tsx`.
  - Parser fails gracefully on intentionally broken fixture.
  - CSS scanner finds `.webix_hcell` but not `.weebix_hcell`.
  - Worker pool distributes work; one worker throwing does not crash the pool.
  - Cache-aware: re-running on unchanged tree skips all files.
  - Stable-ID hash: same inputs → same hash; line number changes → same hash; file path change → different hash.

### Out

- Real rule visitors — Phase 5.
- `enhanced-resolve` for alias resolution — M2.
- Plugin auto-detection — pinned plugin list only.

---

## 2. File-level decomposition

```
src/
  scanners/
    walk.ts                   file walker (gitignore + globs)
    parser.ts                 babel wrapper
    parser-options.ts         canonical plugin list
    css-scanner.ts            CSS regex pass
    legacy-scanner.ts         non-parseable fallback
    worker-pool.ts            bounded thread pool
    cache-aware.ts            walk + cache + dispatch
  util/
    paths.ts                  relative-path helpers; sha256
    hashing.ts                findingIdHash per §9.4
tests/
  unit/
    scanners/
      walk.test.ts
      parser.test.ts
      css-scanner.test.ts
      legacy-scanner.test.ts
      worker-pool.test.ts
      cache-aware.test.ts
    util/
      hashing.test.ts
      paths.test.ts
  integration/
    scanners/
      walk.test.ts            # temp repo w/ .gitignore, asserts omitted
      cache-aware.test.ts     # change one file; only that file re-parsed
```

`package.json`: add `@babel/parser`, `@babel/traverse`, `@types/babel__traverse`, `ignore`, `picomatch` deps.

---

## 3. Acceptance criteria

- [ ] Walking the test fixture repo returns the expected file list (committed `expected-file-list.json`).
- [ ] `.gitignore` is honored: a temp repo with `node_modules/foo.js` and a `.gitignore` listing `node_modules/` produces a walk that omits it.
- [ ] Symlink loops terminate.
- [ ] `include`/`exclude` globs honored; deterministic order (sorted).
- [ ] Parser succeeds on the fixture corpus JS/TS files.
- [ ] Parser fails on `legacy/old.min.js`; error captured; sweep does not throw.
- [ ] CSS scanner finds `.webix_hcell` but not `.weebix_hcell`.
- [ ] Worker pool size defaults to 4; tunable via env `DEWEBIX_SCAN_PARALLEL`.
- [ ] Worker pool emits `summary.skippedCount` for cached files.
- [ ] Pool never deadlocks even if one worker throws.
- [ ] Cache-aware: re-running walk on unchanged tree skips all files (cache-hit count == file count).
- [ ] Single-file edit invalidates that file only.
- [ ] Stable-ID hash: line number changes do not change hash; file path changes do.

## Verification

```bash
npm test -- --grep scanners
npm test -- --grep hash
```

Manual smoke (committed `tests/integration/scanners/walk.test.ts`):

1. Create a temp repo: `a.js`, `b.tsx`, `c.css`, `d.min.js`, `e.scss`, plus `node_modules/x.js`, with `.gitignore` listing `node_modules/`.
2. Run walker.
3. Assert `d.min.js` is in `skippedFiles` with reason.
4. Assert `node_modules/x.js` is not in the file list.
5. Re-run walker; assert zero parse invocations (use a spy on the parser).

---

## 4. Tasks

### Task 4.1 — File walker

**Description:** Implement walk. Use `ignore` for `.gitignore`, `picomatch` for globs. Symlink-safe via visited-inode set.

**Acceptance:**
- [ ] Walks only files matching `include`.
- [ ] Excludes `exclude` patterns.
- [ ] Excludes `.gitignore`-listed paths.
- [ ] Symlink loop safe.
- [ ] Deterministic order.

**Files touched:** `src/scanners/walk.ts`, `tests/unit/scanners/walk.test.ts`, `tests/integration/scanners/walk.test.ts`, `src/util/paths.ts`.

### Task 4.2 — Parser abstraction

**Description:** `@babel/parser` wrapper. Plugins (committed): `jsx`, `typescript`, `classProperties`, `decorators-legacy`, `dynamicImport`, `optionalChaining`, `nullishCoalescingOperator`, `objectRestSpread`, `asyncGenerators`. Returns AST or captured error.

**Acceptance:**
- [ ] Parser succeeds on the fixture corpus.
- [ ] Parser fails on `legacy/old.min.js`; error captured.
- [ ] TS-only syntax fixture file parses.

**Files touched:** `src/scanners/parser.ts`, `src/scanners/parser-options.ts`, `tests/unit/scanners/parser.test.ts`.

### Task 4.3 — CSS + legacy scanners

**Description:** CSS scanner emits raw findings (rule WX-CSS-SELECTOR lands Phase 5). Legacy scanner is regex-based; emits skipped-files record with reason.

**Acceptance:**
- [ ] CSS scanner finds `.webix_hcell` but not `.weebix_hcell`.
- [ ] Legacy scanner records parse-error for non-parseable files.
- [ ] Both deterministic for fixed input.

**Files touched:** `src/scanners/css-scanner.ts`, `src/scanners/legacy-scanner.ts`, `tests/unit/scanners/css-scanner.test.ts`, `tests/unit/scanners/legacy-scanner.test.ts`.

### Task 4.4 — Worker pool

**Description:** `node:worker_threads`-based bounded pool. Each worker accepts one file at a time; errors caught as `{ file, error }`; aggregates timings.

**Acceptance:**
- [ ] Pool size tunable via env.
- [ ] Errors don't crash the pool.
- [ ] Pool emits a work-distribution summary.

**Files touched:** `src/scanners/worker-pool.ts`, `tests/unit/scanners/worker-pool.test.ts`.

### Task 4.5 — Cache-aware orchestration

**Description:** Glue. walk → cache check → parse/scanner dispatch → skip-record aggregation. (Wires to `src/index/hash-cache.ts` from Phase 3.)

**Acceptance:**
- [ ] Re-run on unchanged tree skips all files.
- [ ] Single-file edit invalidates that file only.

**Files touched:** `src/scanners/cache-aware.ts`, `tests/integration/scanners/cache-aware.test.ts`.

### Task 4.6 — Stable-ID hash utility

**Description:** `src/util/hashing.ts` exporting `findingIdHash(rule, astPath, entityId)` per §9.4 formula. Test asserts: line-number change → same hash; file-path change → different hash.

**Acceptance:**
- [ ] Same inputs produce same hash byte-for-byte.
- [ ] Line numbers change → same hash.
- [ ] File path change → different hash.

**Files touched:** `src/util/hashing.ts`, `tests/unit/util/hashing.test.ts`.

---

## 5. Checkpoint (post-Phase-4)

- [ ] `npm test --grep scanners` green.
- [ ] Walking the corpus produces the committed `expected-file-list.json` byte-equal.
- [ ] Parser fails gracefully on the bad fixture.
- [ ] Worker pool does not deadlock.
- [ ] Cache-aware re-run skips all files.
- [ ] Stable-ID hash utility in place.

## 6. Commit guidance

- Commit 1: `build(deps): add @babel/parser, @babel/traverse, ignore, picomatch`.
- Commit 2: `feat(scanners): file walker honoring include/exclude/.gitignore`.
- Commit 3: `feat(scanners): @babel/parser abstraction + plugin set`.
- Commit 4: `feat(scanners): CSS + legacy scanners with deterministic output`.
- Commit 5: `feat(scanners): bounded worker-thread pool`.
- Commit 6: `feat(scanners): cache-aware orchestration (hash-cache aware)`.
- Commit 7: `feat(util): stable finding-id hash per §9.4`.
