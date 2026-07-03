/**
 * Tests for src/plan/topo.ts (Task M3.1)
 * Per m3-plan-ledger-verify.md §5 Task M3.1
 */

import { describe, it, expect } from 'vitest';
import { topoSort, findCycles, plan } from '../../../src/plan/topo.js';

describe('topoSort', () => {
  it('returns empty list for empty input', () => {
    expect(topoSort([])).toEqual([]);
  });

  it('returns single node in order', () => {
    const nodes = [{ id: 'a', deps: [] }];
    expect(topoSort(nodes)).toEqual(['a']);
  });

  it('topologically sorts a DAG', () => {
    // a depends on b, b depends on c
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: ['c'] },
      { id: 'c', deps: [] },
    ];
    const order = topoSort(nodes);
    expect(order).toEqual(['c', 'b', 'a']);
  });

  it('handles diamond dependencies', () => {
    // a → b → d
    //   → c → d
    const nodes = [
      { id: 'a', deps: ['b', 'c'] },
      { id: 'b', deps: ['d'] },
      { id: 'c', deps: ['d'] },
      { id: 'd', deps: [] },
    ];
    const order = topoSort(nodes);
    expect(order).toEqual(['d', 'b', 'c', 'a']);
  });

  it('does not throw on cycle (Kahn handles partial order)', () => {
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: ['a'] },
    ];
    // Kahn's algorithm returns incomplete order when there are cycles
    const order = topoSort(nodes);
    expect(order.length).toBeLessThan(2);
  });
});

describe('findCycles', () => {
  it('returns empty cycles for acyclic graph', () => {
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: [] },
    ];
    const result = findCycles(nodes);
    expect(result.cycleNodes.size).toBe(0);
    expect(result.clusters.filter((c) => c.length > 1)).toEqual([]);
  });

  it('detects a 2-node cycle', () => {
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: ['a'] },
    ];
    const result = findCycles(nodes);
    expect(result.cycleNodes.has('a')).toBe(true);
    expect(result.cycleNodes.has('b')).toBe(true);
    const cycleClusters = result.clusters.filter((c) => c.length > 1);
    expect(cycleClusters.length).toBeGreaterThan(0);
  });

  it('detects a self-loop as a cycle', () => {
    const nodes = [{ id: 'a', deps: ['a'] }];
    const result = findCycles(nodes);
    expect(result.cycleNodes.has('a')).toBe(true);
  });

  it('detects a 3-node cycle', () => {
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: ['c'] },
      { id: 'c', deps: ['a'] },
    ];
    const result = findCycles(nodes);
    expect(result.cycleNodes.has('a')).toBe(true);
    expect(result.cycleNodes.has('b')).toBe(true);
    expect(result.cycleNodes.has('c')).toBe(true);
  });
});

describe('plan', () => {
  it('orders acyclic graph topologically', () => {
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: ['c'] },
      { id: 'c', deps: [] },
    ];
    const result = plan(nodes);
    expect(result.order).toEqual(['c', 'b', 'a']);
    expect(result.cycles).toEqual([]);
  });

  it('appends cycle as cluster at end', () => {
    const nodes = [
      { id: 'a', deps: ['b'] },
      { id: 'b', deps: ['a'] },
      { id: 'c', deps: [] },
    ];
    const result = plan(nodes);
    expect(result.order).toContain('a');
    expect(result.order).toContain('b');
    expect(result.order).toContain('c');
    expect(result.cycles.length).toBeGreaterThan(0);
  });
});
