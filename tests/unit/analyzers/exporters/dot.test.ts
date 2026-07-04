/**
 * Unit tests for the DOT exporter.
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.3
 */

import { describe, it, expect } from 'vitest';
import { exportDot } from '../../../../src/analyzers/exporters/dot.js';
import type { TypedGraph } from '../../../../src/analyzers/graph.js';

const makeGraph = (): TypedGraph => ({
  nodes: [
    { id: '1', label: 'A', kind: 'view' },
    { id: '2', label: 'B', kind: 'view' },
  ],
  edges: [
    { from: '1', to: '2', kind: 'references', weight: 1 },
  ],
  generatedAt: '1970-01-01T00:00:00.000Z',
});

describe('exportDot', () => {
  it('first non-empty line is exactly "digraph TypedGraph {"', () => {
    const g = makeGraph();
    const output = exportDot(g);
    const lines = output.split('\n').filter((l) => l.trim().length > 0);
    expect(lines[0]).toBe('digraph TypedGraph {');
  });

  it('last line is exactly "}"', () => {
    const g = makeGraph();
    const output = exportDot(g);
    const lines = output.split('\n');
    expect(lines[lines.length - 1].trim()).toBe('}');
  });

  it('node count matches g.nodes.length', () => {
    const g = makeGraph();
    const output = exportDot(g);
    const nodeCount = (output.match(/^\s*"\S+" \[label=/gm) ?? []).length;
    expect(nodeCount).toBe(g.nodes.length);
  });

  it('escapes double-quote in node labels', () => {
    const g: TypedGraph = {
      nodes: [{ id: '1', label: 'label with "quotes"', kind: 'view' }],
      edges: [],
      generatedAt: '1970-01-01T00:00:00.000Z',
    };
    const output = exportDot(g);
    // Backslash-escaped double-quote should appear.
    expect(output).toContain('\\"');
    expect(output).toContain('label with \\"quotes\\"');
  });

  it('escapes backslash in node labels', () => {
    const g: TypedGraph = {
      nodes: [{ id: '1', label: 'label\\with\\backslash', kind: 'view' }],
      edges: [],
      generatedAt: '1970-01-01T00:00:00.000Z',
    };
    const output = exportDot(g);
    expect(output).toContain('\\\\');
  });
});
