/**
 * Migration strategy annotations (strangler fig pattern)
 * Per m3-plan-ledger-verify.md §5 Task M3.3
 */

import type { WaveAssignment } from './waves.js';

export type Strategy = 'strangler' | 'big-bang' | 'incremental';

export interface StrategyLabel {
  phase: string;
  description: string;
}

/** Map wave ranges to strangler phase labels */
const STRANGLER_LABELS: Array<[number, number | null, StrategyLabel]> = [
  [0, 0, { phase: 'Foundation', description: 'Shared utilities, shims, theme tokens' }],
  [1, 2, { phase: 'Isolate', description: 'Seal wrappers, decouple proxies' }],
  [3, 4, { phase: 'Scaffold', description: 'React component scaffolding, ID migration' }],
  [5, 6, { phase: 'Substitute', description: 'Replace leaf components, extract data fetch' }],
  [7, 8, { phase: 'Remove', description: 'Strip Webix imports, verify clean' }],
  [9, null, { phase: 'Polish', description: 'Layout skeleton, performance, parity tests' }],
];

/** Annotate waves with strategy labels */
export function annotateWaves(waves: WaveAssignment[], strategy: Strategy): WaveAssignment[] {
  if (strategy !== 'strangler') return waves;

  return waves.map((wave) => {
    const label = STRANGLER_LABELS.find(([min, max]) => {
      const hi = max ?? Infinity;
      return wave.wave >= min && wave.wave <= hi;
    });
    return {
      ...wave,
      reason: label ? `${label[2].phase}: ${label[2].description}` : wave.reason,
    };
  });
}

/** Emit waves as a markdown checklist */
export function wavesToMarkdown(waves: WaveAssignment[]): string {
  const lines: string[] = ['## Migration Waves', ''];
  for (const wave of waves) {
    lines.push(`### Wave ${wave.wave}${wave.reason ? ` — *${wave.reason}*` : ''}`);
    lines.push('');
    for (const node of wave.nodes) {
      lines.push(`- [ ] \`${node}\``);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Emit waves as JSON for programmatic consumption */
export function wavesToJson(waves: WaveAssignment[]): object {
  return { waves, generatedAt: new Date().toISOString() };
}
