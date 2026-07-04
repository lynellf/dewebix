/**
 * Graphviz DOT exporter for TypedGraph.
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.2
 *
 * Emits:
 *   digraph TypedGraph {
 *     rankdir=LR;
 *     node [shape=box, fontname=monospace];
 *     "node-id" [label="label (kind)"];
 *     "from" -> "to" [label="kind"];
 *   }
 */

import type { TypedGraph } from '../graph.js';

function escapeDotLabel(s: string): string {
  return s.replace(/[\\"]/g, '\\$&');
}

export function exportDot(g: TypedGraph): string {
  const lines: string[] = ['digraph TypedGraph {'];
  lines.push('  rankdir=LR;');
  lines.push('  node [shape=box, fontname=monospace];');

  for (const n of g.nodes) {
    lines.push(`  "${escapeDotLabel(n.id)}" [label="${escapeDotLabel(`${n.label} (${n.kind})`)}"];`);
  }

  for (const e of g.edges) {
    lines.push(`  "${escapeDotLabel(e.from)}" -> "${escapeDotLabel(e.to)}" [label="${escapeDotLabel(e.kind)}"];`);
  }

  lines.push('}');
  return lines.join('\n');
}
