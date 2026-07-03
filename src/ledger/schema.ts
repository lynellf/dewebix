/**
 * Ledger schema types for `.dewebix/state.json`
 * Per spec §13 and m3-plan-ledger-verify.md §2
 */

export type EntityStatus =
  | 'pending'
  | 'in-progress'
  | 'migrated'
  | 'verified'
  | 'blocked'
  | 'deferred';

export interface LedgerEntity {
  status: EntityStatus;
  updatedAt: string; // ISO 8601
  by?: string;
  notes?: string;
  remainingRisks?: string[];
}

export type LedgerEventType =
  | 'verify'
  | 'sweep'
  | 'mark'
  | 'plan-refresh'
  | 'init';

export interface LedgerEvent {
  ts: string; // ISO 8601
  event: LedgerEventType;
  details?: Record<string, unknown>;
}

export interface Ledger {
  planHash: string;
  toolVersion: string;
  schemaVersion: number;
  entities: Record<string, LedgerEntity>;
  log: LedgerEvent[];
}

/** Create an empty ledger */
export function createLedger(planHash: string, toolVersion: string): Ledger {
  return {
    planHash,
    toolVersion,
    schemaVersion: 1,
    entities: {},
    log: [],
  };
}

/** Create an entity update stub */
export function createEntity(
  status: EntityStatus,
  by?: string,
  notes?: string,
): LedgerEntity {
  return {
    status,
    updatedAt: new Date().toISOString(),
    by,
    notes,
  };
}

/** Coverage statistics computed from ledger */
export interface LedgerCoverage {
  total: number;
  migrated: number;
  verified: number;
  inProgress: number;
  pending: number;
  blocked: number;
  deferred: number;
  percent: number;
}

export function computeCoverage(ledger: Ledger): LedgerCoverage {
  const entities = Object.values(ledger.entities);
  const total = entities.length;
  if (total === 0) {
    return { total: 0, migrated: 0, verified: 0, inProgress: 0, pending: 0, blocked: 0, deferred: 0, percent: 0 };
  }
  const migrated = entities.filter((e) => e.status === 'migrated').length;
  const verified = entities.filter((e) => e.status === 'verified').length;
  const inProgress = entities.filter((e) => e.status === 'in-progress').length;
  const pending = entities.filter((e) => e.status === 'pending').length;
  const blocked = entities.filter((e) => e.status === 'blocked').length;
  const deferred = entities.filter((e) => e.status === 'deferred').length;
  const percent = Math.round(((migrated + verified) / total) * 100);
  return { total, migrated, verified, inProgress, pending, blocked, deferred, percent };
}

/** Suggested next entity (highest-priority pending/in-progress with fewest remaining risks) */
export function suggestNextEntity(ledger: Ledger): string | null {
  const entries = Object.entries(ledger.entities);
  // Priority: blocked > in-progress > pending > deferred
  const priority: Record<EntityStatus, number> = { blocked: 0, 'in-progress': 1, pending: 2, deferred: 3, migrated: 4, verified: 5 };
  entries.sort(([, ea], [, eb]) => {
    const pa = priority[ea.status] ?? 4;
    const pb = priority[eb.status] ?? 4;
    if (pa !== pb) return pa - pb;
    const ra = ea.remainingRisks?.length ?? 0;
    const rb = eb.remainingRisks?.length ?? 0;
    return ra - rb;
  });
  return entries[0]?.[0] ?? null;
}
