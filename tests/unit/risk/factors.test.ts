/**
 * Unit tests for risk/factors.ts.
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.4
 */

import { describe, it, expect } from 'vitest';
import { computeRisk, explainFactors, type FactorContext } from '../../../src/risk/factors.js';

const ZERO_CTX: FactorContext = {
  hasProtoLifecycleOverride: false,
  wrapperLevel: null,
  externalRefFileCount: 0,
  syncChainCrossModuleEdges: 0,
  hasCustomProxyTransform: false,
  hasCssInternalSelector: false,
  hasLayoutHazard: false,
  hasDynamicIdRef: false,
  hasTemplateEmbeddedHandler: false,
};

const MAXED_CTX: FactorContext = {
  hasProtoLifecycleOverride: true,   // +2
  wrapperLevel: 'L3',                // +3
  externalRefFileCount: 10,          // +2 (>=8)
  syncChainCrossModuleEdges: 5,      // capped +2
  hasCustomProxyTransform: true,     // +1
  hasCssInternalSelector: true,      // +1
  hasLayoutHazard: true,             // +1
  hasDynamicIdRef: true,             // +1
  hasTemplateEmbeddedHandler: true,  // +1
  // Total: 2+3+2+2+1+1+1+1+1 = 14 → clamped to 5
};

describe('computeRisk', () => {
  it('zero-input: score 0', () => {
    expect(computeRisk(ZERO_CTX)).toBe(0);
  });

  it('maxed-out: score 5 (clamped)', () => {
    expect(computeRisk(MAXED_CTX)).toBe(5);
  });

  it('proto-lifecycle: +2', () => {
    const ctx: FactorContext = { ...ZERO_CTX, hasProtoLifecycleOverride: true };
    expect(computeRisk(ctx)).toBe(2);
  });

  it('leaky-wrapper L1: +1', () => {
    const ctx: FactorContext = { ...ZERO_CTX, wrapperLevel: 'L1' };
    expect(computeRisk(ctx)).toBe(1);
  });

  it('leaky-wrapper L2: +2', () => {
    const ctx: FactorContext = { ...ZERO_CTX, wrapperLevel: 'L2' };
    expect(computeRisk(ctx)).toBe(2);
  });

  it('leaky-wrapper L3: +3', () => {
    const ctx: FactorContext = { ...ZERO_CTX, wrapperLevel: 'L3' };
    expect(computeRisk(ctx)).toBe(3);
  });

  it('externalRefFileCount 2: no increment', () => {
    const ctx: FactorContext = { ...ZERO_CTX, externalRefFileCount: 2 };
    expect(computeRisk(ctx)).toBe(0);
  });

  it('externalRefFileCount 3: +1', () => {
    const ctx: FactorContext = { ...ZERO_CTX, externalRefFileCount: 3 };
    expect(computeRisk(ctx)).toBe(1);
  });

  it('externalRefFileCount 8: +2', () => {
    const ctx: FactorContext = { ...ZERO_CTX, externalRefFileCount: 8 };
    expect(computeRisk(ctx)).toBe(2);
  });

  it('syncChainCrossModuleEdges capped at +2', () => {
    const ctx: FactorContext = { ...ZERO_CTX, syncChainCrossModuleEdges: 10 };
    expect(computeRisk(ctx)).toBe(2);
  });

  it('css-internal: +1', () => {
    const ctx: FactorContext = { ...ZERO_CTX, hasCssInternalSelector: true };
    expect(computeRisk(ctx)).toBe(1);
  });

  it('layout-hazard: +1', () => {
    const ctx: FactorContext = { ...ZERO_CTX, hasLayoutHazard: true };
    expect(computeRisk(ctx)).toBe(1);
  });

  it('dynamic-id: +1', () => {
    const ctx: FactorContext = { ...ZERO_CTX, hasDynamicIdRef: true };
    expect(computeRisk(ctx)).toBe(1);
  });

  it('template-embedded-handlers: +1', () => {
    const ctx: FactorContext = { ...ZERO_CTX, hasTemplateEmbeddedHandler: true };
    expect(computeRisk(ctx)).toBe(1);
  });
});

describe('explainFactors', () => {
  it('zero-input: returns empty array', () => {
    expect(explainFactors(ZERO_CTX)).toEqual([]);
  });

  it('proto-lifecycle: returns proto-lifecycle token', () => {
    const ctx: FactorContext = { ...ZERO_CTX, hasProtoLifecycleOverride: true };
    expect(explainFactors(ctx)).toContain('proto-lifecycle');
  });

  it('L1 wrapper: returns leaky-wrapper token', () => {
    const ctx: FactorContext = { ...ZERO_CTX, wrapperLevel: 'L1' };
    expect(explainFactors(ctx)).toContain('leaky-wrapper');
  });

  it('externalRefFileCount >= 3: returns registry-fanout token', () => {
    const ctx: FactorContext = { ...ZERO_CTX, externalRefFileCount: 5 };
    expect(explainFactors(ctx)).toContain('registry-fanout');
  });

  it('syncChainCrossModuleEdges > 0: returns sync-chain token', () => {
    const ctx: FactorContext = { ...ZERO_CTX, syncChainCrossModuleEdges: 3 };
    expect(explainFactors(ctx)).toContain('sync-chain');
  });
});
