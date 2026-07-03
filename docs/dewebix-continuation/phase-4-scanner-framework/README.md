# Phase 4 — Scanner Framework: Plan Overview

**Status:** PLAN-READY · NIT 1 RESOLVED 2026-07-03 (worker pool: in-process now; real `node:worker_threads` is a hard Phase 6 gate; see [phase-4c §0](./phase-4c-css-legacy-worker.md))
**Phase spec:** [`../m1-phase-4-scanner-framework.md`](../m1-phase-4-scanner-framework.md)
**Goal of phase:** Stand up the file walker, parser abstraction, regex-fallback scanners, worker pool, and cache-aware orchestration. End state: walking a repo classifies every file as `parseable-ast | parseable-css | non-parseable`, applies the hash-cache, and skips unchanged files. **No rule visitors yet** (those land in Phase 5).

---

## 0. What I Found (investigation snapshot)

| Check | Result |
|---|---|
| `.okf/` directory | **Absent.** No OKF docs to consume; investigation is repo-local only. |
| Phase 3 (Index Store) state | ✅ Complete. `src/index/store.ts`, `repo.ts`, `types.ts`, `errors.ts`, `migrations.ts`, `hash-cache.ts`, and `src/index/sql/0001-init.sql` are in place. `readHashCache(path)` / `writeHashCache(map, path)` operate over `Map<relativePath, sha256>`. |
| `src/scanners/` | Empty (only a README stub). |
| `src/util/` | Empty (only a README stub). |
| `sweep` command | Currently emits `E_NOT_IMPLEMENTED_M1` from `src/bin/dewebix.ts:96-110`. **Phase 4 does not wire `sweep` end-to-end** — that lands in Phase 6. Phase 4 ships the framework the command will call. |
| Existing test baseline | 39 tests pass (Phase 1 + 2 + 3); vitest config enforces ≥80% line coverage on `src/scanners/**` (effective the moment scanner files land). |
| Dependency audit | `@babel/parser@7.29.7` ✅ installed (transitive). `@babel/traverse` ❌ missing. `@types/babel__traverse` ❌ missing. `ignore@5.x` ✅ installed. `picomatch@4.0.5` ✅ installed. |
| TS strictness | `strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `module: NodeNext` (ESM with `.js` import suffixes required). |
| Worker-thread + ESM | Node 20+; must use `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })` to spawn a module worker from ESM source. |

### Open concerns (carry forward)

1. **Worker-pool approach — RESOLVED 2026-07-03** (NIT 1 from plan-reviewer-a, medium): Phase 4 ships an **in-process async semaphore** under the `WorkerPool` class. Real `node:worker_threads` is a **hard Phase 6 acceptance criterion** before M2 perf gating. Public surface is unchanged. Full decision recorded in [`phase-4c-css-legacy-worker.md` §0](./phase-4c-css-legacy-worker.md).
2. **`cache-aware.ts` double-reads files** (NIT 2 from plan-reviewer-a, minor): sha256 then parse = two reads per file. Documented as R17; deferred to Phase 6 (mtime pre-check) without blocking 4D. **No action in Phase 4.**
3. **Decorators plugin mapping** (NIT 3 from plan-reviewer-a, minor): spec writes `'decorators-legacy'`, but `@babel/parser` 7.x renamed the plugin to `'decorators'` with `decoratorsBeforeExport` set explicitly. The mapping `['decorators', { decoratorsBeforeExport: false }]` in `BABEL_PARSER_OPTIONS` is semantically equivalent. A maintainer note has been added to [`phase-4b-walker-and-parser.md` §1](./phase-4b-walker-and-parser.md) so future readers know the rename happened and why.
4. **Symlink-loop detection** must use the inode (`fs.statSync` → `ino`) of the real path (`fs.realpathSync`), not the lstat result. Track visited `realpath → ino` pairs in a `Set`.
5. **`picomatch` vs. `ignore` ordering**: `.gitignore` filtering via `ignore` runs first (cheap, authoritative). Then `picomatch` matches `config.include`/`config.exclude` over the surviving paths. Walking root `.git/` is unconditionally excluded regardless of `include`.
6. **Cache-aware contract** is the only file that crosses the Phase 3 / Phase 4 boundary. It must consume `readHashCache` / `writeHashCache` from `src/index/hash-cache.ts` and **never** touch SQLite directly (the index store is Phase 3's surface; cache-aware hands off to Phase 5 rule visitors).
7. **Stable-ID hash** is implemented now but has **no consumer in Phase 4**. Phase 5 rule visitors will be its first caller. The test suite must assert the §9.4 contract (line-number-insensitive, path-sensitive, rule+ast-path+entity-sensitivity) by direct unit tests.

---

## 1. Decomposition

| Sub-plan | Files created | Depends on | Estimated implementer cost |
|---|---|---|---|
| **4A — Foundation** | `src/util/paths.ts`, `src/util/hashing.ts`; package.json edits; installs | — | ~$0.04 |
| **4B — Walker + Parser** | `src/scanners/walk.ts`, `src/scanners/parser-options.ts`, `src/scanners/parser.ts` | 4A | ~$0.06 |
| **4C — CSS + Legacy + Worker pool** | `src/scanners/css-scanner.ts`, `src/scanners/legacy-scanner.ts`, `src/scanners/worker-pool.ts` | 4B (parser) | ~$0.06 |
| **4D — Cache-aware orchestration** | `src/scanners/cache-aware.ts` | 4B, 4C, **Phase 3 hash-cache** | ~$0.05 |

Each sub-plan ends with a green test gate. Sub-plan order is **strict** — no parallel implementers unless we explicitly split within a sub-plan.

### Why this order

```
4A (foundation utilities)
   │
   ├──> 4B (walker + parser; walker needs paths.ts)
   │        │
   │        └──> 4C (css-scanner, legacy-scanner, worker-pool
   │                  — worker pool needs parser to do real work)
   │              │
   │              └──> 4D (cache-aware orchestrator wires it all
   │                        together; needs Phase 3 hash-cache)
```

- **4A first** because both `walk.ts` (relative-path helpers) and `hashing.ts` (sha1 truncation) are leaf utilities with no upstream deps. Without them, every other file compiles but tests fail.
- **4B before 4C** because the worker pool's first real task is "parse this file" — designing it before the parser exists is guesswork.
- **4C before 4D** because `cache-aware.ts` must dispatch to css-scanner / legacy-scanner / parser; it can't wire up modules that don't exist.
- **4D last** because it integrates with Phase 3 (`hash-cache.ts`); the contract is cleanest when Phase 3 is settled and 4B/4C are stable.

### What is explicitly out of scope (echoed from spec)

- Rule visitors (`WX-IMPORT`, `WX-UI-ROOT`, …) — **Phase 5**.
- `enhanced-resolve` for alias resolution — **M2**.
- Plugin auto-detection — pinned plugin list only.
- Real `sweep` command implementation — **Phase 6** wires `src/scanners/cache-aware.ts` into `src/commands/sweep.ts` (or a new `src/commands/sweep.ts` if not yet present).
- `watch` mode — **M5**.
- Codemods — **M4**.

---

## 2. Risks (consolidated)

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Worker pool deadlock when one worker throws | Med | High | Each worker wraps the user task in `try/catch`; the pool uses `Promise.allSettled` semantics for batch awaits; per-worker error reported as `{ file, error }` and pool continues. Unit test: pool with one failing task out of 10 must complete with `summary.errors.length === 1` and `summary.completed === 9`. |
| R2 | ESM worker URL resolution in `tsc`-emitted output | Med | Med | Use `new Worker(new URL('./scanner-worker.js', import.meta.url))` form — `tsc` preserves the relative URL. Build the project before running the worker test (`npm run build` step in test setup). Worker file lives next to `worker-pool.ts` and exports a single `parseTask(source, ext)` function. |
| R3 | `@babel/traverse` AST types too loose for `strict: true` | Low | Low | We **do not use** `@babel/traverse` in Phase 4. Only `@babel/parser` is needed (parsing → AST shape). `@babel/traverse` is declared as a dep now to lock it for Phase 5, but its first use is in Phase 5 rule visitors. |
| R4 | Symlink-loop infinite recursion | Med | High | Track visited `(realpath, ino)` pairs in a `Set`. On collision, log debug message and skip subtree. Test creates `dir/a → ../dir` symlink and asserts walk terminates within 1s with the loop-excluded subtree empty. |
| R5 | Picomatch `**` semantics differ from `ignore` patterns | Med | Med | Filter with `ignore` first (gitignore semantics, handles `.gitignore` in subdirectories). Apply `picomatch` over the surviving list. Document order in `walk.ts` header. |
| R6 | Hash-cache drift if walker hashes change mid-walk | Low | Med | `cache-aware.ts` reads cache once at start; computes hashes file-by-file after parse; **only writes the cache after the full walk completes successfully**. A failed walk leaves the on-disk cache unchanged. |
| R7 | Coverage gate (≥80% lines on `src/scanners/**`) fails on first commit | Med | Med | Each sub-plan’s gate explicitly runs `npm test --coverage` and reports. If below threshold, the sub-plan is not "done". Symlink-loop test, error-injection tests, and ts-only-syntax tests are coverage-critical and are called out in 4B and 4C. |
| R8 | `paths.test.ts` cross-platform paths (macOS vs Linux CI) | Low | Low | Tests use `path.posix.join` for expected outputs; the walker returns paths with platform separators. Tests assert `path.relative(repoRoot, absPath)` form (always POSIX-style on the relative side) is normalized via `path.sep`. Document this in `paths.ts` JSDoc. |
| R9 | `crypto.createHash` from `node:crypto` vs `crypto.subtle` (web) | Low | Low | We use `node:crypto` only (Node 20+ environment). Never `globalThis.crypto`. |
| R10 | `@types/babel__traverse` version drift vs `@babel/parser` | Low | Med | Pin both to `^7.x` and pin `@babel/parser` to a known major. After install, run `npm ls @babel/parser @babel/traverse` and record in commit message. |

---

## 3. Verification gates (per sub-plan)

| Sub-plan | Gate command | Pass criteria |
|---|---|---|
| 4A | `npm test -- --grep 'util/paths\|util/hashing'` | All tests green; coverage on `src/util/paths.ts` and `src/util/hashing.ts` ≥ 80% lines. |
| 4B | `npm test -- --grep 'scanners/(walk\|parser)'` | All tests green; coverage on `walk.ts`, `parser.ts`, `parser-options.ts` ≥ 80% lines. |
| 4C | `npm test -- --grep 'scanners/(css\|legacy\|worker)'` | All tests green; coverage on `css-scanner.ts`, `legacy-scanner.ts`, `worker-pool.ts` ≥ 80% lines. |
| 4D | `npm test -- --grep 'scanners/cache-aware'` and `npm run build` | All tests green; integration test asserts (a) second run skips all files, (b) one-file edit invalidates only that file. |
| **Phase 4 final** | `npm test -- --grep scanners` and `npm run build` and `npm test --coverage` | All green; `src/scanners/**` ≥ 80% lines; `src/util/**` ≥ 80% lines; tsc emits without error. |

---

## 4. Commit guidance (carry forward from spec §6)

1. `build(deps): add @babel/traverse, @types/babel__traverse; pin @babel/parser, ignore, picomatch as direct deps`
2. `feat(util): paths helpers (relative path, sha256)` — lands with 4A tests
3. `feat(util): stable finding-id hash per spec §9.4` — lands with 4A hashing tests
4. `feat(scanners): file walker honoring include/exclude/.gitignore + symlink loop safety`
5. `feat(scanners): @babel/parser abstraction with pinned plugin set (jsx, typescript, classProperties, …)`
6. `feat(scanners): CSS selector scanner (WX-CSS-SELECTOR stub)` + `feat(scanners): legacy regex fallback for non-parseable files`
7. `feat(scanners): bounded worker_threads pool with per-worker error isolation`
8. `feat(scanners): cache-aware orchestration wired to Phase 3 hash-cache`

Each commit ends with `npm test` green.

---

## 5. Open questions for overseer / reviewer

1. **Worker pool size default**: spec says 4, env `DEWEBIX_SCAN_PARALLEL`. Confirm before 4C.
2. **Worker pool fallback**: if `node:worker_threads` is unavailable (unlikely on Node 20+), do we degrade to sequential or hard-fail? Recommend: degrade with a warning; sequential dispatch is correct, just slower.
3. **`.gitignore` semantics in monorepos with nested `.gitignore`**: `ignore` package handles this natively. Confirm we want `.gitignore` honored at every directory level, not just the repo root.
4. **Should `cache-aware.ts` write a per-file hash incrementally or batch at the end?** Recommendation: batch at the end (one writeFileSync); simpler, atomic, no partial state on crash. Implemented in 4D.
5. **`paths.ts` should it return absolute + relative pairs, or only relative?** Spec says "absolute + repo-relative paths sorted deterministically". Implemented as `{ absolute: string; relative: string }[]`.

---

## 6. Sub-plan index

- [`phase-4a-foundation.md`](./phase-4a-foundation.md) — install + paths.ts + hashing.ts
- [`phase-4b-walker-and-parser.md`](./phase-4b-walker-and-parser.md) — walk.ts + parser.ts + parser-options.ts
- [`phase-4c-css-legacy-worker.md`](./phase-4c-css-legacy-worker.md) — css-scanner.ts + legacy-scanner.ts + worker-pool.ts
- [`phase-4d-orchestration.md`](./phase-4d-orchestration.md) — cache-aware.ts