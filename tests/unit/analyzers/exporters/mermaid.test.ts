/**
 * Unit tests for the Mermaid exporter.
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.3
 */

import { describe, it, expect } from 'vitest';
import { exportMermaid } from '../../../../src/analyzers/exporters/mermaid.js';
import type { TypedGraph } from '../../../../src/analyzers/graph.js';

const makeGraph = (): TypedGraph => ({
  nodes: [
    { id: '1', label: 'A', kind: 'view' },
    { id: '2', label: 'B', kind: 'view' },
  ],
  edges: [
    { from: '1', to: '2', kind: 'references', weight: 1 },
    { from: '2', to: '1', kind: 'defines', weight: 1 },
  ],
  generatedAt: '1970-01-01T00:00:00.000Z',
});

describe('exportMermaid', () => {
  it('first line is exactly "flowchart LR"', () => {
    const g = makeGraph();
    const output = exportMermaid(g);
    const firstLine = output.split('\n')[0];
    expect(firstLine).toBe('flowchart LR');
  });

  it('node count matches g.nodes.length', () => {
    const g = makeGraph();
    const output = exportMermaid(g);
    // Node declarations match the pattern: id["label (kind)"] where id may contain underscores.
    const nodeDecls = (output.match(/^\s*[\w]+\["/gm) ?? []).length;
    expect(nodeDecls).toBe(g.nodes.length);
  });

  it('defines edges use -->|defines| arrow notation', () => {
    const g: TypedGraph = {
      nodes: [
        { id: '1', label: 'A', kind: 'view' },
        { id: '2', label: 'B', kind: 'view' },
      ],
      edges: [{ from: '2', to: '1', kind: 'defines', weight: 1 }],
      generatedAt: '1970-01-01T00:00:00.000Z',
    };
    const output = exportMermaid(g);
    expect(output).toContain('-->|defines|');
  });

  it('non-defines edges use --> arrow', () => {
    const g: TypedGraph = {
      nodes: [
        { id: '1', label: 'A', kind: 'view' },
        { id: '2', label: 'B', kind: 'view' },
      ],
      edges: [{ from: '1', to: '2', kind: 'references', weight: 1 }],
      generatedAt: '1970-01-01T00:00:00.000Z',
    };
    const output = exportMermaid(g);
    expect(output).toContain(' --> ');
  });

  it('escapes < > & characters in labels', () => {
    const g: TypedGraph = {
      nodes: [{ id: '1', label: 'label <with> & chars', kind: 'view' }],
      edges: [],
      generatedAt: '1970-01-01T00:00:00.000Z',
    };
    const output = exportMermaid(g);
    expect(output).toContain('\\<');
    expect(output).toContain('\\>');
    expect(output).toContain('&amp;');  // & must be escaped as &amp; in Mermaid
  });
});
