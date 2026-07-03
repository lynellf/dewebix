import { describe, it, expect, beforeEach } from 'vitest';
import { WorkerPool, type PoolTask } from '../../../src/scanners/worker-pool.js';

describe('WorkerPool', () => {
  describe('pool size', () => {
    it('defaults to 4', () => {
      const pool = new WorkerPool<number, number>({ handler: async (n) => n });
      // Access private field via any cast (testing internals).
      expect((pool as unknown as { maxConcurrent: number }).maxConcurrent).toBe(4);
    });

    it('env DEWEBIX_SCAN_PARALLEL=2 overrides default', () => {
      const pool = new WorkerPool<number, number>({
        env: { DEWEBIX_SCAN_PARALLEL: '2' },
        handler: async (n) => n,
      });
      expect((pool as unknown as { maxConcurrent: number }).maxConcurrent).toBe(2);
    });

    it('opts.size overrides env', () => {
      const pool = new WorkerPool<number, number>({
        size: 1,
        env: { DEWEBIX_SCAN_PARALLEL: '8' },
        handler: async (n) => n,
      });
      expect((pool as unknown as { maxConcurrent: number }).maxConcurrent).toBe(1);
    });
  });

  describe('task execution', () => {
    it('all tasks complete', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async (n) => n * 2,
      });
      const tasks: PoolTask<number, number>[] = [
        { file: { absolute: '/a', relative: 'a' }, input: 1 },
        { file: { absolute: '/b', relative: 'b' }, input: 2 },
        { file: { absolute: '/c', relative: 'c' }, input: 3 },
      ];
      const { results, summary } = await pool.submitAll(tasks);
      expect(summary.total).toBe(3);
      expect(summary.completed).toBe(3);
      expect(summary.errors).toBe(0);
    });

    it('every input file has one result', async () => {
      const pool = new WorkerPool<string, string>({
        handler: async (s) => s.toUpperCase(),
      });
      const tasks: PoolTask<string, string>[] = [
        { file: { absolute: '/a', relative: 'a' }, input: 'a' },
        { file: { absolute: '/b', relative: 'b' }, input: 'b' },
        { file: { absolute: '/c', relative: 'c' }, input: 'c' },
      ];
      const { results } = await pool.submitAll(tasks);
      const absSet = new Set(results.map((r) => r.file.absolute));
      expect(absSet.size).toBe(3);
    });

    it('one failing task does not crash the pool', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async (n) => {
          if (n === 2) throw new Error('intentional failure');
          return n * 2;
        },
      });
      const tasks: PoolTask<number, number>[] = Array.from({ length: 5 }, (_, i) => ({
        file: { absolute: `/f${i}`, relative: `f${i}` },
        input: i,
      }));
      const { summary } = await pool.submitAll(tasks);
      expect(summary.errors).toBe(1);
      expect(summary.completed).toBe(4);
    });

    it('all tasks failing still resolves', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async () => {
          throw new Error('always fails');
        },
      });
      const tasks: PoolTask<number, number>[] = [
        { file: { absolute: '/a', relative: 'a' }, input: 1 },
        { file: { absolute: '/b', relative: 'b' }, input: 2 },
      ];
      const { summary } = await pool.submitAll(tasks);
      expect(summary.total).toBe(2);
      expect(summary.errors).toBe(2);
      expect(summary.completed).toBe(0);
    });

    it('bounded concurrency bounds in-flight tasks', async () => {
      let maxInFlight = 0;
      let currentInFlight = 0;
      const pool = new WorkerPool<number, number>({
        size: 2,
        handler: async (n) => {
          currentInFlight++;
          maxInFlight = Math.max(maxInFlight, currentInFlight);
          await new Promise((r) => setTimeout(r, 10));
          currentInFlight--;
          return n;
        },
      });
      const tasks: PoolTask<number, number>[] = Array.from({ length: 6 }, (_, i) => ({
        file: { absolute: `/f${i}`, relative: `f${i}` },
        input: i,
      }));
      await pool.submitAll(tasks);
      expect(maxInFlight).toBeLessThanOrEqual(2);
    });

    it('shutdown rejects new submits', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async (n) => n,
      });
      await pool.shutdown();
      const result = await pool.submit({
        file: { absolute: '/a', relative: 'a' },
        input: 1,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('POOL_CLOSED');
      }
    });

    it('submitAll returns correct summary totals', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async (n) => n,
      });
      const tasks: PoolTask<number, number>[] = [
        { file: { absolute: '/a', relative: 'a' }, input: 1 },
        { file: { absolute: '/b', relative: 'b' }, input: 2 },
        { file: { absolute: '/c', relative: 'c' }, input: 3 },
      ];
      const { summary } = await pool.submitAll(tasks);
      expect(summary.completed + summary.errors).toBe(summary.total);
    });

    it('summary.durationMs is non-negative', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async (n) => n,
      });
      const { summary } = await pool.submitAll([
        { file: { absolute: '/a', relative: 'a' }, input: 1 },
      ]);
      expect(summary.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('perWorker is reported in summary', async () => {
      const pool = new WorkerPool<number, number>({
        size: 4,
        handler: async (n) => n,
      });
      const { summary } = await pool.submitAll([
        { file: { absolute: '/a', relative: 'a' }, input: 1 },
      ]);
      expect(summary.perWorker).toBeDefined();
      expect(Array.isArray(summary.perWorker)).toBe(true);
    });

    it('handler can be async', async () => {
      const pool = new WorkerPool<number, number>({
        handler: async (n) => {
          await new Promise((r) => setTimeout(r, 5));
          return n * 3;
        },
      });
      const { results } = await pool.submitAll([
        { file: { absolute: '/a', relative: 'a' }, input: 2 },
      ]);
      expect(results[0].ok).toBe(true);
      if (results[0].ok) {
        expect(results[0].output).toBe(6);
      }
    });

    it('handler can throw synchronously', async () => {
      const pool = new WorkerPool<number, number>({
        handler: (n) => {
          if (n === 0) throw new Error('zero not allowed');
          return Promise.resolve(n);
        },
      });
      const { summary } = await pool.submitAll([
        { file: { absolute: '/a', relative: 'a' }, input: 0 },
      ]);
      expect(summary.errors).toBe(1);
    });
  });
});
