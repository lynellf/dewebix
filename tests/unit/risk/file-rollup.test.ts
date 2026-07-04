/**
 * Unit tests for risk/file-rollup.ts.
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.4
 */

import { describe, it, expect } from 'vitest';
import { rollupFileRisk, classifyBand, recommendStrategy, type FileRollupContext } from '../../../src/risk/file-rollup.js';

const EMPTY_SIGNAL_COUNTS = {
  protoUiCount: 0,
  webixUiCount: 0,
  wrapperCount: 0,
  layoutDepth: 0,
  dataProxyCount: 0,
  styleHookCount: 0,
  eventCount: 0,
};

describe('classifyBand', () => {
  it('0: low', () => expect(classifyBand(0)).toBe('low'));
  it('20: low', () => expect(classifyBand(20)).toBe('low'));
  it('21: medium', () => expect(classifyBand(21)).toBe('medium'));
  it('45: medium', () => expect(classifyBand(45)).toBe('medium'));
  it('46: high', () => expect(classifyBand(46)).toBe('high'));
  it('70: high', () => expect(classifyBand(70)).toBe('high'));
  it('71: critical', () => expect(classifyBand(71)).toBe('critical'));
  it('100: critical', () => expect(classifyBand(100)).toBe('critical'));
});

describe('rollupFileRisk', () => {
  it('all-negative signals → score 0', () => {
    const ctx: FileRollupContext = {
      directWebixUiLayout: false,
      nestedLayoutContainers: false,
      protoUiCount: 0,
      globalDollarRefs: 0,
      webixEventApiUsage: false,
      dataLoadingSignals: false,
      cssInternalTargets: 0,
      reactWrapperAroundWebix: false,
      imperativeDomNearWebix: false,
      unknownDynamicConfig: false,
      fileHasTests: true,
      webixIsolatedBehindBoundary: true,
      dataFetchAlreadyAbstracted: true,
      stylingAlreadyExternalized: true,
    };
    const result = rollupFileRisk('test.jsx', ctx, EMPTY_SIGNAL_COUNTS);
    expect(result.fileRiskScore).toBe(0);
    expect(result.fileRiskLevel).toBe('low');
  });

  it('all-positive signals → clamped at 100', () => {
    const ctx: FileRollupContext = {
      directWebixUiLayout: true,    // +15
      nestedLayoutContainers: true, // +10
      protoUiCount: 5,             // +25
      globalDollarRefs: 1,        // +10
      webixEventApiUsage: true,    // +8
      dataLoadingSignals: true,    // +15
      cssInternalTargets: 1,       // +12
      reactWrapperAroundWebix: true,  // +10
      imperativeDomNearWebix: true,    // +10
      unknownDynamicConfig: true,      // +10
      fileHasTests: false,
      webixIsolatedBehindBoundary: false,
      dataFetchAlreadyAbstracted: false,
      stylingAlreadyExternalized: false,
    };
    const result = rollupFileRisk('test.jsx', ctx, EMPTY_SIGNAL_COUNTS);
    expect(result.fileRiskScore).toBe(100);
    expect(result.fileRiskLevel).toBe('critical');
  });

  it('recommendedStrategy: inline when protoUiCount >= 1 and layoutDepth >= 2', () => {
    const ctx: FileRollupContext = {
      directWebixUiLayout: false, nestedLayoutContainers: false, protoUiCount: 0,
      globalDollarRefs: 0, webixEventApiUsage: false, dataLoadingSignals: false,
      cssInternalTargets: 0, reactWrapperAroundWebix: false,
      imperativeDomNearWebix: false, unknownDynamicConfig: false,
      fileHasTests: false, webixIsolatedBehindBoundary: false,
      dataFetchAlreadyAbstracted: false, stylingAlreadyExternalized: false,
    };
    const signalCounts = { ...EMPTY_SIGNAL_COUNTS, protoUiCount: 1, layoutDepth: 2 };
    const result = rollupFileRisk('test.jsx', ctx, signalCounts);
    expect(result.recommendedStrategy).toBe('inline');
  });

  it('recommendedStrategy: scaffold when reactWrapperAroundWebix', () => {
    const ctx: FileRollupContext = {
      directWebixUiLayout: false, nestedLayoutContainers: false, protoUiCount: 0,
      globalDollarRefs: 0, webixEventApiUsage: false, dataLoadingSignals: false,
      cssInternalTargets: 0, reactWrapperAroundWebix: true,
      imperativeDomNearWebix: false, unknownDynamicConfig: false,
      fileHasTests: false, webixIsolatedBehindBoundary: false,
      dataFetchAlreadyAbstracted: false, stylingAlreadyExternalized: false,
    };
    const result = rollupFileRisk('test.jsx', ctx, EMPTY_SIGNAL_COUNTS);
    expect(result.recommendedStrategy).toBe('scaffold');
  });

  it('recommendedStrategy: replace by default', () => {
    const ctx: FileRollupContext = {
      directWebixUiLayout: false, nestedLayoutContainers: false, protoUiCount: 0,
      globalDollarRefs: 0, webixEventApiUsage: false, dataLoadingSignals: false,
      cssInternalTargets: 0, reactWrapperAroundWebix: false,
      imperativeDomNearWebix: false, unknownDynamicConfig: false,
      fileHasTests: false, webixIsolatedBehindBoundary: false,
      dataFetchAlreadyAbstracted: false, stylingAlreadyExternalized: false,
    };
    const result = rollupFileRisk('test.jsx', ctx, EMPTY_SIGNAL_COUNTS);
    expect(result.recommendedStrategy).toBe('replace');
  });
});
