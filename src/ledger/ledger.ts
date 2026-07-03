/**
 * Ledger read/write for `.dewebix/state.json`
 * Per spec §13 and m3-plan-ledger-verify.md §2
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Ledger, LedgerEntity, EntityStatus, LedgerEvent } from './schema.js';

const DEFAULT_LEDGER_PATH = '.dewebix/state.json';

/** Read ledger from disk (returns undefined if absent) */
export function readLedger(path?: string): Ledger | undefined {
  const fp = path ?? DEFAULT_LEDGER_PATH;
  if (!existsSync(fp)) return undefined;
  try {
    const raw = readFileSync(fp, 'utf-8');
    const parsed = JSON.parse(raw);
    // Forward-compat: preserve unknown keys
    return parsed as Ledger;
  } catch {
    return undefined;
  }
}

/** Write ledger to disk */
export function writeLedger(ledger: Ledger, path?: string): void {
  const fp = path ?? DEFAULT_LEDGER_PATH;
  const dir = dirname(fp);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const json = JSON.stringify(ledger, null, 2) + '\n';
  writeFileSync(fp, json, 'utf-8');
}

/** Initialize or load ledger */
export function initLedger(planHash: string, toolVersion: string, path?: string): Ledger {
  const fp = path ?? DEFAULT_LEDGER_PATH;
  const existing = readLedger(fp);
  if (existing) return existing;
  const ledger: Ledger = {
    planHash,
    toolVersion,
    schemaVersion: 1,
    entities: {},
    log: [{ ts: new Date().toISOString(), event: 'init', details: { planHash } }],
  };
  writeLedger(ledger, fp);
  return ledger;
}

/** Update a single entity's status */
export function markEntity(
  ledger: Ledger,
  entityId: string,
  status: EntityStatus,
  opts?: { by?: string; notes?: string; risks?: string[] },
): Ledger {
  const entity: LedgerEntity = {
    status,
    updatedAt: new Date().toISOString(),
    by: opts?.by,
    notes: opts?.notes,
    remainingRisks: opts?.risks,
  };
  const updated: Ledger = {
    ...ledger,
    entities: { ...ledger.entities, [entityId]: entity },
    log: [
      ...ledger.log,
      {
        ts: new Date().toISOString(),
        event: 'mark',
        details: { entityId, status, by: opts?.by, notes: opts?.notes },
      },
    ],
  };
  return updated;
}

/** Append a log event */
export function appendLog(
  ledger: Ledger,
  event: LedgerEvent['event'],
  details?: Record<string, unknown>,
): Ledger {
  return {
    ...ledger,
    log: [
      ...ledger.log,
      { ts: new Date().toISOString(), event, details },
    ],
  };
}

/** Check if ledger is stale relative to a plan hash */
export function isStale(ledger: Ledger, currentPlanHash: string): boolean {
  return ledger.planHash !== currentPlanHash;
}

/** Refresh plan hash */
export function refreshPlanHash(ledger: Ledger, newPlanHash: string): Ledger {
  return {
    ...ledger,
    planHash: newPlanHash,
    log: [
      ...ledger.log,
      { ts: new Date().toISOString(), event: 'plan-refresh', details: { planHash: newPlanHash } },
    ],
  };
}
