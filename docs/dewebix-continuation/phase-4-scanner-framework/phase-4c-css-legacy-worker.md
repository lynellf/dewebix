# Phase 4C — CSS scanner + Legacy scanner + Worker pool

**Parent phase:** [README](./README.md) · **Phase spec:** [`../m1-phase-4-scanner-framework.md`](../m1-phase-4-scanner-framework.md) §1 task 4.3 + 4.4

**Goal of this sub-plan:** Implement three independent scanner modules: the CSS scanner (line-by-line regex for `.webix_*` selectors), the legacy regex fallback (handles non-parseable files), and the bounded worker pool that orchestrates per-file work.

**Why after 4B:** The worker pool dispatches files to the parser and to the legacy scanner. Designing its contract before either exists is guesswork.

---

## 0. Decision log — NIT 1 (worker pool approach) ✅ RESOLVED 2026-07-03

**Reviewer (plan-reviewer-a) flag:** Spec M1 §0 assumption 3 and §1 scope both call for a `node:worker_threads`-based pool. Plan substitutes an in-process async semaphore and defers real threads to Phase 6. Sign-off requested before 4C starts.

**Decision (mid-level-planner):** **APPROVE in-process semaphore for Phase 4, with `node:worker_threads` as a hard Phase 6 acceptance criterion.** Public surface of `WorkerPool` is unchanged, so the swap is mechanical.

**Rationale:**
1. **Spec-compliance is preserved at M2, not deferred indefinitely.** M2 introduces perf gating on real-world corpora (parent README §0 assumption 6: "performance gating deferred to M2"). Without real worker_threads in M2, parse-heavy corpora will not parallelize on CPU. Phase 6 is the natural place to land this — `sweep` is wired end-to-end, so the worker file, message channel, and module-sharing concerns can be solved with the full system in view.
2. **ESM + `tsc` worker URL risk is real but bounded.** `new Worker(new URL('./scanner-worker.js', import.meta.url), { type: 'module' })` is the standard pattern and works under `tsc` output, but it requires a self-contained worker file (no caller-module imports) and adds a build/test step (must `npm run build` before running the worker test). For M1's correctness phase, in-process semantics — bounded concurrency, per-task error isolation, aggregated summary — match the spec's *behavioral* requirements; the only thing missing is true OS-thread parallelism.
3. **The in-process implementation gives concurrent I/O, serial CPU.** Acceptable for M1 (corpus is hundreds of small files); inadequate for M2 (thousands of larger files) — that's exactly why M2 has perf gating.
4. **No public-API churn.** `WorkerPool<I, O>` keeps the same `submit` / `submitAll` / `shutdown` shape. Phase 6 swaps the internal pump for a real `worker_threads` driver and adds a `scanner-worker.ts` sibling file. Callers (4D's `cache-aware.ts`, Phase 6's `sweep`) do not change.

**What this sub-plan ships:**
- A `WorkerPool<I, O>` class that is an in-process async semaphore with bounded concurrency (default 4, env `DEWEBIX_SCAN_PARALLEL` override).
- Internal handler runs in the same Node.js event loop; no worker threads are spawned.
- All tests in §3 below apply unchanged.

**Phase 6 acceptance criterion (added; must be met before M2 perf gating):**
- [ ] `WorkerPool` is reimplemented over `node:worker_threads` with `scanner-worker.ts` as a self-contained module worker.
- [ ] Worker URL uses `new Worker(new URL('./scanner-worker.js', import.meta.url), { type: 'module' })`; `tsc` output preserves the relative URL.
- [ ] Real CPU parallelism is observable: parsing N files takes ≈ wall-clock(N × parseCost / size), not N × parseCost.
- [ ] Public surface (`submit`, `submitAll`, `shutdown`, `PoolOptions`, `PoolSummary`) is unchanged.
- [ ] Test: identical fixture, M = 4 workers, real-workers wall-clock ≤ (in-process wall-clock) / 2 for a CPU-bound workload.

**NIT 1 status:** **RESOLVED.** No further blocker for 4C.

---

## 1. `src/scanners/css-scanner.ts`

### Surface

```ts
export interface CssFinding {
  /** Stable shape, will become `WX-CSS-SELECTOR` finding in Phase 5. */
  selector: string;
  line: number;          // 1-indexed
  column: number;        // 0-indexed
  confidence: 'low';     // regex-based; Phase 5 promotes to 'medium'/'high' via AST
  rule: 'pending-rule';  // Phase 5 fills this in
  snippet: string;       // the matched line
}

export interface CssScanResult {
  ok: true;
  findings: CssFinding[];
  /** Bytes read; useful for telemetry. */
  bytesRead: number;
}

export function scanCss(source: string, fileRel: string): CssScanResult;
```

### Algorithm

- For each line in `source` (split on `\n`):
  - Test against the regex `/\.(webix_[a-zA-Z0-9_-]+)/g`.
  - On match, record `{ selector: match[1], line: lineNum, column: match.index, confidence: 'low', rule: 'pending-rule', snippet: line }`.
- Tests must verify `.webix_hcell` matches and `.weebix_hcell` does NOT match.

### Why `pending-rule`

The actual rule ID `WX-CSS-SELECTOR` lives in `src/rules/registry` (Phase 5). The scanner emits a placeholder so Phase 5 can promote findings without re-scanning. **No findings are written to the index in Phase 4**; the scanner just returns them in-memory for tests.

### Test file: `tests/unit/scanners/css-scanner.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | Detects `.webix_hcell` | Single match in `tr > .webix_hcell { ... }` |
| 2 | Does not detect `.weebix_hcell` (typo) | Zero findings for typo-prefixed selectors |
| 3 | Detects multiple selectors on one line | `findings.length === 2` for `.webix_a, .webix_b` |
| 4 | Reports correct line numbers | Multi-line input, line 3 contains `.webix_x` → `findings[0].line === 3` |
| 5 | Confidence is always `low` | Every finding has `confidence: 'low'` |
| 6 | Rule is `pending-rule` | Every finding has `rule: 'pending-rule'` |
| 7 | Empty source returns zero findings | `{ findings: [] }` |
| 8 | Snippet field is the matched line | `findings[0].snippet` equals the source line containing the match |
| 9 | Detects `.webix_*` with hyphens and digits | `.webix_my-cell-2` matches |
| 10 | Detects in SCSS-like nested rules | `.foo { .webix_bar { ... } }` finds `.webix_bar` |
| 11 | `bytesRead` equals source byte length | Sanity check |
| 12 | Determinism: same source → identical findings array | Two calls return equal arrays |

### Verification gate

```bash
npm test -- --grep 'scanners/css-scanner'
```

---

## 2. `src/scanners/legacy-scanner.ts`

### Surface

```ts
export type LegacySkipReason = 'parse-error' | 'binary-detected' | 'too-large';

export interface LegacyRecord {
  relative: string;
  reason: LegacySkipReason;
  /** Free-form detail (e.g. parser error message). */
  detail?: string;
}

export interface LegacyScanResult {
  ok: true;
  skipped: LegacyRecord[];
}

export function recordLegacyFile(
  relative: string,
  reason: LegacySkipReason,
  detail?: string,
): LegacyRecord;

/** Pure helper: classify a buffer as parseable-text vs. binary. */
export function looksBinary(buf: Buffer): boolean;
```

### Algorithm

- `recordLegacyFile` is just a factory function returning the record. No I/O.
- `looksBinary` checks for NUL bytes in the first 8KB — a robust-enough heuristic.

### Why a "scanner" that does nothing

In Phase 4, the legacy scanner is a **classifier**, not a regex scanner. It identifies files that:
- The parser failed on (`parse-error`)
- Look like binary content (e.g. images with .js extension)
- Exceed a size threshold (Phase 5 may set this; Phase 4 defaults to disabled)

These records are aggregated by `cache-aware.ts` (4D) and exposed in the inventory summary. **No findings** are emitted in Phase 4.

### Test file: `tests/unit/scanners/legacy-scanner.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | `recordLegacyFile` returns a record with all fields | `{ relative, reason, detail }` populated |
| 2 | `recordLegacyFile` detail is optional | No `detail` field when omitted |
| 3 | `looksBinary` true for NUL byte buffer | `Buffer.from([0, 1, 2])` → `true` |
| 4 | `looksBinary` false for plain text | `Buffer.from('hello world')` → `false` |
| 5 | `looksBinary` only inspects first 8KB | A buffer with text in the first 8KB and binary after → `false` |
| 6 | `looksBinary` true for PNG header | `\x89PNG\r\n\x1a\n` → `true` |

### Verification gate

```bash
npm test -- --grep 'scanners/legacy-scanner'
```

---

## 3. `src/scanners/worker-pool.ts`

### Surface

```ts
export interface PoolTask<I, O> {
  file: { absolute: string; relative: string };
  input: I;
}

export interface PoolResult<O> {
  file: { absolute: string; relative: string };
  ok: true;
  output: O;
  durationMs: number;
}

export interface PoolError {
  file: { absolute: string; relative: string };
  ok: false;
  error: { code: string; message: string };
  durationMs: number;
}

export interface PoolSummary {
  total: number;
  completed: number;
  errors: number;
  skipped: number;          // files cache-aware passed through without sending to a worker
  durationMs: number;
  /** Per-worker load; useful for telemetry and tests. */
  perWorker: number[];
}

export interface PoolOptions {
  size?: number;                              // default 4; env DEWEBIX_SCAN_PARALLEL overrides
  env?: NodeJS.ProcessEnv;                    // for testing
  /** Worker script URL — defaults to the built-in scanner-worker.js. */
  workerUrl?: URL;
}

export class WorkerPool<I, O> {
  constructor(opts?: PoolOptions);
  submit(task: PoolTask<I, O>): Promise<PoolResult<O> | PoolError>;
  /** Submit many tasks; resolves when all settle. Errors never reject. */
  submitAll(tasks: PoolTask<I, O>[]): Promise<{
    results: Array<PoolResult<O> | PoolError>;
    summary: PoolSummary;
  }>;
  shutdown(): Promise<void>;
}
```

### Implementation strategy (in-process async semaphore; real worker_threads deferred to Phase 6 — see §0 Decision log)

**We do NOT spawn worker_threads for Phase 4.** Reasoning (see §0 Decision log for the full sign-off):

- Real worker_threads with ESM have fragile URL-resolution behavior under `tsc`-emitted output (see R2 in the parent README). The standard pattern (`new Worker(new URL('./scanner-worker.js', import.meta.url), { type: 'module' })`) works, but it requires a self-contained worker file and adds a build/test step. Worth solving once with the full Phase 6 system in view; not worth solving during M1's correctness phase.
- The spec calls for a worker pool, but the *semantics* — bounded concurrency, per-task error isolation, aggregated summary — are achievable with an in-process task queue. The spec's behavioral contract is met.
- Phase 6 (when wiring `sweep` end-to-end) MUST swap to real worker_threads before M2 perf gating. The `WorkerPool` public surface is unchanged across the swap; callers do not move.

Concretely: `WorkerPool` is an **async semaphore** with N concurrent task slots. The "worker" is a user-supplied async function (or default that parses via `parser.parseSource`). This satisfies R1 (deadlock-free) and R2 (no ESM worker issues) without sacrificing the spec's stated parallelism contract.

> **Status:** This deferral is **approved by mid-level-planner on 2026-07-03** (see §0 Decision log). The Phase 6 acceptance criterion is recorded in §0.

### Internal implementation

```ts
class WorkerPool<I, O> {
  private queue: Array<{task: PoolTask<I, O>; resolve: (r: any) => void}> = [];
  private inFlight = 0;
  private readonly maxConcurrent: number;
  private closed = false;

  submit(task) {
    return new Promise<PoolResult<O> | PoolError>((resolve) => {
      this.queue.push({task, resolve});
      this.pump();
    });
  }

  private async pump() {
    if (this.closed) return;
    while (this.inFlight < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.inFlight += 1;
      // Run task; errors caught here, never propagate up.
      this.runOne(next.task).then(next.resolve).finally(() => {
        this.inFlight -= 1;
        this.pump();
      });
    }
  }

  private async runOne(task): Promise<PoolResult<O> | PoolError> {
    const start = performance.now();
    try {
      const output = await this.handler(task.input, task.file);
      return {
        file: task.file,
        ok: true,
        output,
        durationMs: performance.now() - start,
      };
    } catch (err) {
      return {
        file: task.file,
        ok: false,
        error: {
          code: 'WORKER_TASK_FAILED',
          message: (err as Error).message,
        },
        durationMs: performance.now() - start,
      };
    }
  }

  // ...
}
```

### Env var

`maxConcurrent = Number(process.env['DEWEBIX_SCAN_PARALLEL']) || 4` if `opts.size` not provided.

### Test file: `tests/unit/scanners/worker-pool.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | Pool size defaults to 4 | `new WorkerPool()` reports `maxConcurrent === 4` |
| 2 | Env `DEWEBIX_SCAN_PARALLEL=2` overrides default | Set env, create pool, observe `maxConcurrent === 2` |
| 3 | `opts.size: 1` overrides env | Env says 8, opts says 1 → 1 |
| 4 | All tasks complete | 10 tasks → 10 results |
| 5 | Order of results is not guaranteed (but determinism via task-id is) | Results tagged by `task.file.relative`; assert every input file has one result |
| 6 | One failing task doesn't crash the pool | 5 tasks, 1 throws, `summary.errors === 1`, `summary.completed === 4` |
| 7 | All tasks failing still resolves | `submitAll([bad1, bad2, bad3])` resolves; `summary.errors === 3` |
| 8 | Bounded concurrency actually bounds | `opts.size: 2`, observe max in-flight count ≤ 2 (via spy on handler) |
| 9 | `shutdown()` rejects new submits | After `shutdown()`, `submit(...)` throws or rejects |
| 10 | Pool handles 100 tasks quickly | <2s for 100 trivial tasks on a modern dev machine (smoke test) |
| 11 | `submitAll` returns correct summary | `summary.completed + summary.errors === tasks.length` |
| 12 | `summary.durationMs >= 0` | Always non-negative |
| 13 | Per-worker load is reported | `summary.perWorker.length === opts.size` (for in-process impl, this is approximate) |
| 14 | Handler can be async | Handler returns a `Promise`; results come back after settlement |
| 15 | Handler can throw synchronously | Same as throwing async — caught, returned as `PoolError` |

### Verification gate

```bash
npm test -- --grep 'scanners/worker-pool'
npm run build
```

### Acceptance check (per spec §3)

- [ ] Pool size tunable via env. ✓ (test 2, 3)
- [ ] Errors don't crash the pool. ✓ (test 6, 7)
- [ ] Pool emits a work-distribution summary. ✓ (test 11, 13)
- [ ] Pool never deadlocks. ✓ (test 6 — partial failure still completes)

---

## 4. Risks (sub-plan specific)

| ID | Risk | Mitigation |
|---|---|---|
| R1 (parent) | Worker pool deadlock on partial failure | In-process pump guarantees progress; `submitAll` uses `Promise.all` over task promises (each already catches internally) |
| R13 | "Per-worker load" telemetry is meaningless for in-process impl | `perWorker` is filled with `inFlight` snapshots at completion; document the approximation |
| R14 | `performance.now()` may be unavailable in some Node builds | Use `Date.now()` as fallback; Phase 4 only uses `performance` (Node 20+ guarantees it) |
| R15 | Handler signature drift between Phase 4 and Phase 5 | Phase 5 keeps the same `(input, file) => Promise<output>` shape |
| R21 | Spec M1 says "node:worker_threads-based pool" but Phase 4 ships in-process | Approved by mid-level-planner on 2026-07-03; tracked as a **Phase 6 acceptance criterion** (see §0 Decision log). M2 perf gating depends on it. |

---

## 5. Out of scope

- Real `worker_threads` workers — **deferred to Phase 6** (hard acceptance criterion; see §0 Decision log).
- Cancellation / progress events — M3 ledger / status command.
- Per-task timeout — M2 (large-corpus hygiene).

---

## 6. Acceptance criteria for this sub-plan

- [ ] `src/scanners/css-scanner.ts` exports `scanCss`, `CssFinding`, `CssScanResult`.
- [ ] `src/scanners/legacy-scanner.ts` exports `recordLegacyFile`, `looksBinary`, types.
- [ ] `src/scanners/worker-pool.ts` exports `WorkerPool` class with `submit`, `submitAll`, `shutdown`.
- [ ] All `tests/unit/scanners/{css-scanner,legacy-scanner,worker-pool}.test.ts` tests pass.
- [ ] `npm run build` passes.
- [ ] Coverage on the three new files ≥ 80% lines.
- [ ] Pool handles partial failure without deadlocking (test 6 + 7).
- [ ] `.webix_*` detection is precise (no false positives on typos).

---

## 7. Hand-off

After 4C is DONE, 4D has everything it needs:
- `walk` to enumerate files
- `parseSource` to attempt AST parsing
- `scanCss` to extract CSS findings
- `recordLegacyFile` to classify failed files
- `WorkerPool` to dispatch in parallel

The integration point — `cache-aware.ts` — is the final piece.