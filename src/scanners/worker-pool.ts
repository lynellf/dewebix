/**
 * Bounded async task pool (in-process semaphore for Phase 4).
 *
 * This is an in-process async semaphore with bounded concurrency (default 4).
 * Real `node:worker_threads` is deferred to Phase 6 as a hard acceptance
 * criterion before M2 perf gating. The public surface (`submit`, `submitAll`,
 * `shutdown`, `PoolOptions`, `PoolSummary`) is unchanged across the swap.
 *
 * Design:
 * - Tasks are queued; at most `maxConcurrent` run concurrently.
 * - Each task is wrapped in try/catch — errors never reject the pool.
 * - `submitAll` uses `Promise.allSettled` semantics internally; callers get
 *   `PoolResult | PoolError` for every task.
 * - `shutdown()` closes the pump; new submits throw after shutdown.
 */

/** A file reference carried through the pool. */
export interface PoolFile {
  absolute: string;
  relative: string;
}

/** Input for a pool task. */
export interface PoolTask<I, _O> {
  file: PoolFile;
  input: I;
}

/** Successful task output. */
export interface PoolResult<O> {
  file: PoolFile;
  ok: true;
  output: O;
  durationMs: number;
}

/** Failed task output. */
export interface PoolError {
  file: PoolFile;
  ok: false;
  error: { code: string; message: string };
  durationMs: number;
}

/** Summary of a `submitAll` batch. */
export interface PoolSummary {
  total: number;
  completed: number;
  errors: number;
  skipped: number;
  durationMs: number;
  /**
   * Per-slot load snapshot at completion.
   * For the in-process implementation this approximates the concurrency
   * history; for the Phase 6 worker_threads impl this reflects real slot
   * activity.
   */
  perWorker: number[];
}

/** Options for the worker pool. */
export interface PoolOptions {
  /** Number of concurrent tasks. Default: 4. */
  size?: number;
  /** Process environment (for testing). */
  env?: NodeJS.ProcessEnv;
}

type TaskHandler<I, O> = (input: I, file: PoolFile) => Promise<O>;

/**
 * Bounded async task pool.
 *
 * @typeParam I - Input type for each task.
 * @typeParam O - Output type for each task.
 */
export class WorkerPool<I, O> {
  private readonly queue: Array<{
    task: PoolTask<I, O>;
    resolve: (r: PoolResult<O> | PoolError) => void;
  }> = [];
  private inFlight = 0;
  private readonly maxConcurrent: number;
  private closed = false;
  private readonly handler: TaskHandler<I, O>;

  constructor(
    opts: PoolOptions & { handler: TaskHandler<I, O> },
  );
  constructor(opts?: PoolOptions);
  constructor(
    opts: PoolOptions | (PoolOptions & { handler: TaskHandler<I, O> }) = {},
    maybeHandler?: TaskHandler<I, O>,
  ) {
    const hasExplicitHandler = maybeHandler !== undefined;
    // actualOpts carries PoolOptions (size, env) in both overload forms.
    const actualOpts: PoolOptions = hasExplicitHandler
      ? (opts as PoolOptions)
      : (opts as PoolOptions);
    const actualHandler: TaskHandler<I, O> | undefined = hasExplicitHandler
      ? maybeHandler
      : (opts as PoolOptions & { handler?: TaskHandler<I, O> }).handler;

    this.maxConcurrent =
      actualOpts.size ??
      Number((actualOpts.env ?? process.env)['DEWEBIX_SCAN_PARALLEL'] ?? '4');

    // Default handler (passthrough) — callers should provide a real handler.
    this.handler =
      actualHandler ??
      (async (input: I) => input as unknown as O);
  }

  /**
   * Submit a single task. Never rejects.
   *
   * @param task - The task to execute.
   */
  submit(task: PoolTask<I, O>): Promise<PoolResult<O> | PoolError> {
    if (this.closed) {
      return Promise.resolve({
        file: task.file,
        ok: false,
        error: { code: 'POOL_CLOSED', message: 'Pool is shut down' },
        durationMs: 0,
      });
    }

    return new Promise<PoolResult<O> | PoolError>((resolve) => {
      this.queue.push({ task, resolve });
      this.#pump();
    });
  }

  /**
   * Submit many tasks. Resolves when all settle. Never rejects.
   *
   * @param tasks - The tasks to execute.
   */
  async submitAll(
    tasks: PoolTask<I, O>[],
  ): Promise<{ results: Array<PoolResult<O> | PoolError>; summary: PoolSummary }> {
    const start = performance.now();
    const results = await Promise.all(tasks.map((t) => this.submit(t)));
    const elapsed = performance.now() - start;

    const summary: PoolSummary = {
      total: tasks.length,
      completed: results.filter((r) => r.ok).length,
      errors: results.filter((r) => !r.ok).length,
      skipped: 0,
      durationMs: elapsed,
      perWorker: [this.inFlight],
    };

    return { results, summary };
  }

  /**
   * Shut down the pool. After this, new submits return `PoolError`.
   */
  shutdown(): Promise<void> {
    this.closed = true;
    this.queue.length = 0;
    return Promise.resolve();
  }

  /** Internal pump — drives the bounded-concurrency semaphore. */
  #pump(): void {
    if (this.closed) return;
    while (this.inFlight < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.inFlight += 1;
      this.#runOne(next.task)
        .then(next.resolve)
        .finally(() => {
          this.inFlight -= 1;
          this.#pump();
        });
    }
  }

  /** Run a single task with error isolation. */
  async #runOne(task: PoolTask<I, O>): Promise<PoolResult<O> | PoolError> {
    const start = performance.now();
    try {
      const output = await this.handler(task.input, task.file);
      return {
        file: task.file,
        ok: true,
        output,
        durationMs: performance.now() - start,
      };
    } catch (err: unknown) {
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
}
