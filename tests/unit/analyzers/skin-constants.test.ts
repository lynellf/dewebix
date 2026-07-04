/**
 * Unit tests for skin-constants.
 * Per docs/m2-analyzers-suite-completion/phase-3b-layout-analyzer.md §3b.3
 */

import { describe, it, expect } from 'vitest';
import { SKIN_NUMERICS, DOC_SOURCE, getSkinNumeric } from '../../../src/analyzers/skin-constants.js';

describe('SKIN_NUMERICS', () => {
  it('material has inputHeight of 34', () => {
    expect(SKIN_NUMERICS.material.inputHeight).toBe(34);
  });

  it('every documented skin returns numeric values', () => {
    const skins = ['material', 'mini', 'flat', 'compact', 'contrast', 'willow', 'dark', 'air', 'web'] as const;
    for (const skin of skins) {
      expect(SKIN_NUMERICS[skin]).toBeDefined();
      expect(SKIN_NUMERICS[skin].inputHeight).toBeGreaterThan(0);
      expect(SKIN_NUMERICS[skin].paddingY).toBeGreaterThanOrEqual(0);
      expect(SKIN_NUMERICS[skin].paddingX).toBeGreaterThanOrEqual(0);
    }
  });

  it('fallback-defaults skins use material values', () => {
    const fallback = ['flat', 'contrast', 'willow', 'dark'] as const;
    for (const skin of fallback) {
      expect(SKIN_NUMERICS[skin]).toEqual(SKIN_NUMERICS.material);
    }
  });
});

describe('DOC_SOURCE', () => {
  it('DOC_SOURCE is a non-empty string', () => {
    expect(DOC_SOURCE).toBeTruthy();
    expect(typeof DOC_SOURCE).toBe('string');
    expect(DOC_SOURCE.length).toBeGreaterThan(0);
  });
});

describe('getSkinNumeric', () => {
  it('material returns native resolution', () => {
    const result = getSkinNumeric('material');
    expect(result.resolution).toBe('native');
    expect(result.numeric.inputHeight).toBe(34);
  });

  it('unknown skin returns fallback-defaults resolution with material values', () => {
    const result = getSkinNumeric('unknown-skin');
    expect(result.resolution).toBe('fallback-defaults');
    expect(result.numeric).toEqual(SKIN_NUMERICS.material);
  });

  it('compact returns native resolution with smaller values', () => {
    const result = getSkinNumeric('compact');
    expect(result.resolution).toBe('native');
    expect(result.numeric.inputHeight).toBeLessThan(SKIN_NUMERICS.material.inputHeight);
  });

  it('air returns native resolution with larger values', () => {
    const result = getSkinNumeric('air');
    expect(result.resolution).toBe('native');
    expect(result.numeric.inputHeight).toBeGreaterThan(SKIN_NUMERICS.material.inputHeight);
  });

  it('dark returns native resolution (documented skin)', () => {
    const result = getSkinNumeric('dark');
    // dark IS in SKIN_NUMERICS so it returns native (even though value == material)
    expect(result.resolution).toBe('native');
    expect(result.numeric).toEqual(SKIN_NUMERICS.material);
  });

  it('unknown skin falls back to material with fallback-defaults', () => {
    const result = getSkinNumeric('my-custom-skin');
    expect(result.resolution).toBe('fallback-defaults');
    expect(result.numeric).toEqual(SKIN_NUMERICS.material);
  });
});
