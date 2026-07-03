/**
 * Plan command — topological ordering + wave clustering + cycle detection
 * Per m3-plan-ledger-verify.md §5 Task M3.3
 */

import type { WaveNode } from './waves.js';
import type { Strategy } from './strategies.js';
import { plan as topoPlan } from './topo.js';
import { assignWaves } from './waves.js';
import { annotateWaves, wavesToMarkdown } from './strategies.js';

export interface PlanOptions {
  waves?: boolean;
  strategy?: Strategy;
  unit?: string;
  format?: 'json' | 'md';
  inputNodes?: WaveNode[];
}

export interface PlanOutput {
  order: string[];
  waves?: ReturnType<typeof assignWaves>['waves'];
  cycles: string[][];
  cycleNodes: Set<string>;
  strategy?: Strategy;
  unit?: string;
}

/** Compute a deterministic plan hash from nodes */
export function computePlanHash(nodes: WaveNode[]): string {
  const sorted = [...nodes].sort((a, b) => a.id.localeCompare(b.id));
  const payload = JSON.stringify(sorted);
  // Simple deterministic hash (no crypto dependency)
  let hash = 0;
  for (let i = 0; i < payload.length; i++) {
    hash = ((hash << 5) - hash + payload.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

/** Main plan function */
export function runPlan(nodes: WaveNode[], opts: PlanOptions = {}): PlanOutput {
  const { order, cycles, cycleNodes } = topoPlan(nodes);

  if (opts.waves) {
    const waveNodes = nodes.map((n) => ({
      id: n.id,
      deps: n.deps,
      kind: n.kind,
    }));
    const waveResult = assignWaves(waveNodes);
    const annotated = annotateWaves(waveResult.waves, opts.strategy ?? 'strangler');
    return {
      order,
      waves: annotated,
      cycles,
      cycleNodes,
      strategy: opts.strategy,
      unit: opts.unit,
    };
  }

  return {
    order,
    cycles,
    cycleNodes,
    strategy: opts.strategy,
    unit: opts.unit,
  };
}

/** Format plan output */
export function formatPlan(output: PlanOutput, format: 'json' | 'md' = 'json'): string {
  if (format === 'md') {
    const lines: string[] = ['# Migration Plan', ''];
    if (output.cycles.length > 0) {
      lines.push('## ⚠️ Cycles Detected', '');
      lines.push('Break cycles by adding a shim layer first.', '');
      for (const cycle of output.cycles) {
        lines.push(`- ${cycle.map((id) => `\`${id}\``).join(' → ')}`);
      }
      lines.push('');
    }
    lines.push('## Topological Order', '');
    for (const id of output.order) {
      lines.push(`- \`${id}\``);
    }
    if (output.waves) {
      lines.push('');
      lines.push(wavesToMarkdown(output.waves));
    }
    return lines.join('\n');
  }

  // JSON output
  const cycles = output.cycles.map((c) => [...c]);
  return JSON.stringify(
    {
      order: output.order,
      waves: output.waves,
      cycles,
      cycleCount: cycles.length,
      strategy: output.strategy,
      unit: output.unit,
      generatedAt: new Date().toISOString(),
    },
    null,
    2,
  );
}
