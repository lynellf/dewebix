/**
 * Tests for src/codemods/wrapper.ts (Task M4.6)
 * Per m4-codemods.md §5 Task M4.6
 */

import { describe, it, expect } from 'vitest';
import { refactorWrapper, parseWrapperLevel } from '../../../src/codemods/wrapper.js';

describe('parseWrapperLevel', () => {
  it('parses L0', () => {
    expect(parseWrapperLevel('L0')).toBe('L0');
    expect(parseWrapperLevel('l0')).toBe('L0');
  });
  it('parses L1', () => {
    expect(parseWrapperLevel('L1')).toBe('L1');
  });
  it('parses L2', () => {
    expect(parseWrapperLevel('L2')).toBe('L2');
  });
  it('parses L3', () => {
    expect(parseWrapperLevel('L3')).toBe('L3');
  });
  it('returns unknown for unrecognized values', () => {
    expect(parseWrapperLevel('unknown')).toBe('unknown');
    expect(parseWrapperLevel('')).toBe('unknown');
  });
});

describe('refactorWrapper', () => {
  it('allows L0 without force', () => {
    const result = refactorWrapper({ entityId: 'w:sealed', level: 'L0' });
    expect(result.refused).toBe(false);
  });

  it('allows L1 without force', () => {
    const result = refactorWrapper({ entityId: 'w:instance', level: 'L1' });
    expect(result.refused).toBe(false);
  });

  it('refuses L2 without force', () => {
    const result = refactorWrapper({ entityId: 'w:registry', level: 'L2' });
    expect(result.refused).toBe(true);
    expect(result.reason).toContain('L2');
  });

  it('refuses L3 without force', () => {
    const result = refactorWrapper({ entityId: 'w:data', level: 'L3' });
    expect(result.refused).toBe(true);
    expect(result.reason).toContain('L3');
  });

  it('allows L2 with force', () => {
    const result = refactorWrapper({ entityId: 'w:registry', level: 'L2', force: true });
    expect(result.refused).toBe(false);
  });

  it('allows L3 with force', () => {
    const result = refactorWrapper({ entityId: 'w:data', level: 'L3', force: true });
    expect(result.refused).toBe(false);
  });

  it('blast radius summary is unknown when no finding passed', () => {
    const result = refactorWrapper({ entityId: 'w:data', level: 'L3' });
    expect(result.blastRadiusSummary).toBe('unknown');
  });
});
