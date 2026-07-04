/**
 * JSON exporter for TypedGraph.
 * Per docs/m2-analyzers-suite-completion/phase-3d-graph-analyzer.md §3d.2
 *
 * Identity export — round-trippable.
 */

import type { TypedGraph } from '../graph.js';

export function exportJson(g: TypedGraph): string {
  return JSON.stringify(g, null, 2);
}
