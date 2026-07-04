/**
 * Mermaid flowchart exporter for TypedGraph.
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.2
 *
 * Emits:
 *   flowchart LR
 *     nodeId["label (kind)"]
 *     otherId["label (kind)"]
 *     nodeId -->|kind| otherId
 */

import type { TypedGraph } from '../graph.js';

function sanitiseMermaidId(id: string): string {
  // Replace non-word characters with underscores for valid Mermaid node IDs.
  return id.replace(/\W+/g, '_');
}

function escapeMermaidLabel(s: string): string {
  return s.replace(/[\\"\n<>]/g, '\\$&').replace(/&/g, '&amp;');
}

export function exportMermaid(g: TypedGraph): string {
  const lines: string[] = ['flowchart LR'];

  for (const n of g.nodes) {
    const safeId = sanitiseMermaidId(n.id);
    lines.push(`  ${safeId}["${escapeMermaidLabel(`${n.label} (${n.kind})`)}"]`);
  }

  for (const e of g.edges) {
    const from = sanitiseMermaidId(e.from);
    const to = sanitiseMermaidId(e.to);
    const arrow = e.kind === 'defines' ? ` -->|${escapeMermaidLabel(e.kind)}| ` : ' --> ';
    lines.push(`  ${from}${arrow} ${to}`);
  }

  return lines.join('\n');
}
