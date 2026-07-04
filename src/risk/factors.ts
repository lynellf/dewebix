/**
 * §10.1 Entity risk factors — additive risk scoring.
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.1
 *
 * Per-factor increment table (additive, clamped to 0..5):
 *
 *   factor token                     | increment
 *   ---------------------------------+-----------
 *   proto-lifecycle                  | +2
 *   leaky-wrapper:L1                 | +1
 *   leaky-wrapper:L2                 | +2
 *   leaky-wrapper:L3                 | +3
 *   registry-fanout (3+ refFiles)    | +1
 *   registry-fanout (8+ refFiles)    | +2 (replaces +1, not additive)
 *   sync-chain                       | +1 per chain, capped +2
 *   custom-proxy-transform           | +1
 *   css-internal                     | +1
 *   layout-hazard                    | +1
 *   dynamic-id                       | +1
 *   template-embedded-handlers       | +1
 *
 * Final risk = clamp(sum, 0, 5).
 */

export type RiskFactorToken =
  | 'proto-lifecycle'
  | 'leaky-wrapper'
  | 'registry-fanout'
  | 'sync-chain'
  | 'custom-proxy-transform'
  | 'css-internal'
  | 'layout-hazard'
  | 'dynamic-id'
  | 'template-embedded-handlers';

export interface FactorContext {
  hasProtoLifecycleOverride: boolean;
  wrapperLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'unknown' | null;
  externalRefFileCount: number;
  syncChainCrossModuleEdges: number;
  hasCustomProxyTransform: boolean;
  hasCssInternalSelector: boolean;
  hasLayoutHazard: boolean;
  hasDynamicIdRef: boolean;
  hasTemplateEmbeddedHandler: boolean;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Compute risk score (0..5) from a FactorContext.
 */
export function computeRisk(ctx: FactorContext): 0 | 1 | 2 | 3 | 4 | 5 {
  let n = 0;

  if (ctx.hasProtoLifecycleOverride) n += 2;

  if (ctx.wrapperLevel === 'L1') n += 1;
  else if (ctx.wrapperLevel === 'L2') n += 2;
  else if (ctx.wrapperLevel === 'L3') n += 3;

  if (ctx.externalRefFileCount >= 8) n += 2;
  else if (ctx.externalRefFileCount >= 3) n += 1;

  n += Math.min(ctx.syncChainCrossModuleEdges, 2);

  if (ctx.hasCustomProxyTransform) n += 1;
  if (ctx.hasCssInternalSelector) n += 1;
  if (ctx.hasLayoutHazard) n += 1;
  if (ctx.hasDynamicIdRef) n += 1;
  if (ctx.hasTemplateEmbeddedHandler) n += 1;

  return clamp(n, 0, 5) as 0 | 1 | 2 | 3 | 4 | 5;
}

/**
 * Explain which factor tokens are active for a given FactorContext.
 */
export function explainFactors(ctx: FactorContext): RiskFactorToken[] {
  const tokens: RiskFactorToken[] = [];

  if (ctx.hasProtoLifecycleOverride) tokens.push('proto-lifecycle');
  if (ctx.wrapperLevel === 'L1' || ctx.wrapperLevel === 'L2' || ctx.wrapperLevel === 'L3') {
    tokens.push('leaky-wrapper');
  }
  if (ctx.externalRefFileCount >= 3) tokens.push('registry-fanout');
  if (ctx.syncChainCrossModuleEdges > 0) tokens.push('sync-chain');
  if (ctx.hasCustomProxyTransform) tokens.push('custom-proxy-transform');
  if (ctx.hasCssInternalSelector) tokens.push('css-internal');
  if (ctx.hasLayoutHazard) tokens.push('layout-hazard');
  if (ctx.hasDynamicIdRef) tokens.push('dynamic-id');
  if (ctx.hasTemplateEmbeddedHandler) tokens.push('template-embedded-handlers');

  return tokens;
}
