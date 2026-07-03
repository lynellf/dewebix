/**
 * Tests for src/ledger/schema.ts (Task M3.4)
 * Per m3-plan-ledger-verify.md §5 Task M3.4
 */

import { describe, it, expect } from 'vitest';
import {
  computeCoverage,
  suggestNextEntity,
  createLedger,
  createEntity,
} from '../../../src/ledger/schema.js';

describe('createLedger', () => {
  it('creates a ledger with correct schema', () => {
    const ledger = createLedger('abc123', '0.1.0');
    expect(ledger.planHash).toBe('abc123');
    expect(ledger.toolVersion).toBe('0.1.0');
    expect(ledger.schemaVersion).toBe(1);
    expect(ledger.entities).toEqual({});
    expect(ledger.log).toEqual([]); // log is added by initLedger or appendLog
  });
});

describe('createEntity', () => {
  it('creates an entity with default fields', () => {
    const entity = createEntity('pending');
    expect(entity.status).toBe('pending');
    expect(entity.updatedAt).toBeTruthy();
  });

  it('creates an entity with optional fields', () => {
    const entity = createEntity('migrated', 'agent-1', 'Done');
    expect(entity.status).toBe('migrated');
    expect(entity.by).toBe('agent-1');
    expect(entity.notes).toBe('Done');
  });
});

describe('computeCoverage', () => {
  it('returns zeros for empty ledger', () => {
    const ledger = createLedger('abc', '0.1.0');
    const cov = computeCoverage(ledger);
    expect(cov.total).toBe(0);
    expect(cov.percent).toBe(0);
  });

  it('computes coverage correctly', () => {
    const ledger = createLedger('abc', '0.1.0');
    ledger.entities = {
      a: { status: 'migrated', updatedAt: '2024-01-01T00:00:00Z' },
      b: { status: 'verified', updatedAt: '2024-01-01T00:00:00Z' },
      c: { status: 'in-progress', updatedAt: '2024-01-01T00:00:00Z' },
      d: { status: 'pending', updatedAt: '2024-01-01T00:00:00Z' },
      e: { status: 'blocked', updatedAt: '2024-01-01T00:00:00Z' },
    };
    const cov = computeCoverage(ledger);
    expect(cov.total).toBe(5);
    expect(cov.migrated).toBe(1);
    expect(cov.verified).toBe(1);
    expect(cov.inProgress).toBe(1);
    expect(cov.pending).toBe(1);
    expect(cov.blocked).toBe(1);
    expect(cov.percent).toBe(40); // 2/5 = 40%
  });
});

describe('suggestNextEntity', () => {
  it('returns null for empty ledger', () => {
    const ledger = createLedger('abc', '0.1.0');
    expect(suggestNextEntity(ledger)).toBeNull();
  });

  it('prioritizes blocked over pending', () => {
    const ledger = createLedger('abc', '0.1.0');
    ledger.entities = {
      a: { status: 'pending', updatedAt: '2024-01-01T00:00:00Z' },
      b: { status: 'blocked', updatedAt: '2024-01-01T00:00:00Z' },
    };
    expect(suggestNextEntity(ledger)).toBe('b');
  });

  it('prioritizes in-progress over pending', () => {
    const ledger = createLedger('abc', '0.1.0');
    ledger.entities = {
      a: { status: 'pending', updatedAt: '2024-01-01T00:00:00Z' },
      b: { status: 'in-progress', updatedAt: '2024-01-01T00:00:00Z' },
    };
    expect(suggestNextEntity(ledger)).toBe('b');
  });

  it('prefers fewer remaining risks among same priority', () => {
    const ledger = createLedger('abc', '0.1.0');
    ledger.entities = {
      a: { status: 'pending', updatedAt: '2024-01-01T00:00:00Z', remainingRisks: ['risk1', 'risk2'] },
      b: { status: 'pending', updatedAt: '2024-01-01T00:00:00Z', remainingRisks: ['risk1'] },
    };
    expect(suggestNextEntity(ledger)).toBe('b');
  });
});
