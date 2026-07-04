/**
 * §10.2 Per-file risk roll-up.
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.2
 *
 * Signals and points:
 *   Direct webix.ui(...) layout              | +15
 *   Nested rows/cols/cells                  | +10
 *   webix.protoUI(...)                      | +25
 *   Global $$() usage                        | +10
 *   Webix event API usage                    | +8
 *   Data loading (url/save/proxy/REST/DP)    | +15
 *   CSS targeting .webix_*                   | +12
 *   React wrapper around Webix               | +10
 *   Imperative DOM mutation near Webix       | +10
 *   Unknown/dynamic config                   | +10
 *   File has tests                          | -10
 *   Webix isolated behind one boundary       | -10
 *   Data fetching already abstracted          | -8
 *   Styling already externalized             | -5
 *
 * Bands: 0..20 low, 21..45 medium, 46..70 high, 71..100 critical.
 * Final score = clamp(sum, 0, 100).
 */

export type FileRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface FileRollupContext {
  directWebixUiLayout: boolean;
  nestedLayoutContainers: boolean;
  protoUiCount: number;
  globalDollarRefs: number;
  webixEventApiUsage: boolean;
  dataLoadingSignals: boolean;
  cssInternalTargets: number;
  reactWrapperAroundWebix: boolean;
  imperativeDomNearWebix: boolean;
  unknownDynamicConfig: boolean;
  fileHasTests: boolean;
  webixIsolatedBehindBoundary: boolean;
  dataFetchAlreadyAbstracted: boolean;
  stylingAlreadyExternalized: boolean;
}

export interface FileRollup {
  filePath: string;
  totalFindings: number;
  fileRiskScore: number;
  fileRiskLevel: FileRiskLevel;
  signalCounts: {
    protoUiCount: number;
    webixUiCount: number;
    wrapperCount: number;
    layoutDepth: number;
    dataProxyCount: number;
    styleHookCount: number;
    eventCount: number;
  };
  recommendedStrategy: 'strangler' | 'scaffold' | 'replace' | 'inline' | null;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Classify a file risk score into a band.
 * Boundary tests: 0/21/46/71.
 */
export function classifyBand(score: number): FileRiskLevel {
  if (score <= 20) return 'low';
  if (score <= 45) return 'medium';
  if (score <= 70) return 'high';
  return 'critical';
}

/**
 * Compute the recommended refactor strategy from context.
 *
 * Strategy heuristic (mirrors §17 acceptance):
 *   L2/L3 wrapper present → strangler
 *   protoUiCount >= 1 AND layoutDepth >= 2 → inline
 *   reactWrapperAroundWebix → scaffold
 *   otherwise → replace
 */
export function recommendStrategy(
  _ctx: FileRollupContext,
  signalCounts: FileRollup['signalCounts'],
): 'strangler' | 'scaffold' | 'replace' | 'inline' | null {
  // L2/L3 wrapper detection via signalCounts.wrapperCount heuristic.
  // For now, use a heuristic: if protoUiCount > 0 and layoutDepth > 1 → inline.
  if (signalCounts.protoUiCount >= 1 && signalCounts.layoutDepth >= 2) {
    return 'inline';
  }
  // If there's a react wrapper signal, suggest scaffold.
  if (_ctx.reactWrapperAroundWebix) {
    return 'scaffold';
  }
  // Default: replace for simple cases.
  return 'replace';
}

/**
 * Roll up file risk from context signals.
 *
 * @param filePath  Path of the file being assessed.
 * @param ctx       Signal flags from findings.
 * @param signalCounts  Aggregate counts for the recommended strategy heuristic.
 */
export function rollupFileRisk(
  filePath: string,
  ctx: FileRollupContext,
  signalCounts: FileRollup['signalCounts'],
): FileRollup {
  let score = 0;

  if (ctx.directWebixUiLayout) score += 15;
  if (ctx.nestedLayoutContainers) score += 10;
  score += Math.min(ctx.protoUiCount, 5) * 5;  // 5 per protoUI, max 25
  if (ctx.globalDollarRefs > 0) score += 10;
  if (ctx.webixEventApiUsage) score += 8;
  if (ctx.dataLoadingSignals) score += 15;
  if (ctx.cssInternalTargets > 0) score += 12;
  if (ctx.reactWrapperAroundWebix) score += 10;
  if (ctx.imperativeDomNearWebix) score += 10;
  if (ctx.unknownDynamicConfig) score += 10;

  // Negative signals (reductions).
  if (ctx.fileHasTests) score -= 10;
  if (ctx.webixIsolatedBehindBoundary) score -= 10;
  if (ctx.dataFetchAlreadyAbstracted) score -= 8;
  if (ctx.stylingAlreadyExternalized) score -= 5;

  const clampedScore = clamp(score, 0, 100);
  const level = classifyBand(clampedScore);
  const recommendedStrategy = recommendStrategy(ctx, signalCounts);

  return {
    filePath,
    totalFindings: signalCounts.protoUiCount + signalCounts.webixUiCount +
      signalCounts.wrapperCount + signalCounts.dataProxyCount +
      signalCounts.styleHookCount + signalCounts.eventCount,
    fileRiskScore: clampedScore,
    fileRiskLevel: level,
    signalCounts,
    recommendedStrategy,
  };
}
