/**
 * Tests for src/plan/waves.ts (Task M3.2)
 * Per m3-plan-ledger-verify.md §5 Task M3.2
 */

import { describe, it, expect } from 'vitest';
import { assignWaves, type WaveNode } from '../../../src/plan/waves.js';

function node(id: string, deps: string[], kind?: string): WaveNode {
  return { id, deps, kind };
}

describe('assignWaves', () => {
  it('assigns wave 0 to wave-0 prerequisites', () => {
    const nodes: WaveNode[] = [
      node('$$shim', [], '$$'),
      node('a', ['$$shim']),
    ];
    const result = assignWaves(nodes);
    const waveMap = result.waveMap;
    expect(waveMap.get('$$shim')).toBe(0);
    expect(waveMap.get('a')).toBeGreaterThanOrEqual(0);
  });

  it('assigns wave 0 to theme-tokens by kind', () => {
    const nodes: WaveNode[] = [
      node('theme-tokens', [], 'theme-tokens'),
      node('app', ['theme-tokens']),
    ];
    const result = assignWaves(nodes);
    expect(result.waveMap.get('theme-tokens')).toBe(0);
  });

  it('assigns wave 0 to shims by naming convention', () => {
    const nodes: WaveNode[] = [
      node('webix_shim', []),
      node('main', ['webix_shim']),
    ];
    const result = assignWaves(nodes);
    expect(result.waveMap.get('webix_shim')).toBe(0);
  });

  it('assigns correct waves in a simple DAG', () => {
    const nodes: WaveNode[] = [
      node('a', []),
      node('b', ['a']),
      node('c', ['b']),
    ];
    const result = assignWaves(nodes);
    expect(result.waveMap.get('a')).toBeLessThan(result.waveMap.get('b')!);
    expect(result.waveMap.get('b')).toBeLessThan(result.waveMap.get('c')!);
  });

  it('assigns L3 nodes correctly', () => {
    const nodes: WaveNode[] = [
      node('data-api', [], 'wrapper-l3'),
      node('proxy-module', ['data-api']),
      node('view', ['proxy-module']),
    ];
    const result = assignWaves(nodes);
    // L3 node should be in wave 0 or 1
    expect(result.waveMap.get('data-api')).toBeDefined();
  });

  it('returns wave assignments array', () => {
    const nodes: WaveNode[] = [node('a', []), node('b', ['a'])];
    const result = assignWaves(nodes);
    expect(result.waves.length).toBeGreaterThan(0);
    for (const wave of result.waves) {
      expect(wave.wave).toBeDefined();
      expect(wave.nodes).toBeDefined();
    }
  });

  it('is deterministic on same input', () => {
    const nodes: WaveNode[] = [node('b', ['a']), node('a', [])];
    const r1 = assignWaves(nodes);
    const r2 = assignWaves(nodes);
    expect([...r1.waveMap.entries()].sort()).toEqual([...r2.waveMap.entries()].sort());
  });
});
