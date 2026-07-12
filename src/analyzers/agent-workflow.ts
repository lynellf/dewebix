import type { Database } from '../index/sqlite-adapter.js';
import type { WaveNode } from '../plan/waves.js';

export interface InventoryItem {
  id: number;
  kind: string;
  name: string;
  file: string;
  spanStart: number;
  spanEnd: number;
  findingCount: number;
  maxRisk: number;
}

export interface AgentBrief {
  summary: { files: number; entities: number; findings: number };
  priorityTargets: InventoryItem[];
  nextCommands: string[];
}

interface InventoryRow extends InventoryItem {}

/** List migration units with enough context for an agent to choose a safe target. */
export function listInventory(db: Database, kind?: string): InventoryItem[] {
  const rows = db.prepare<[string | null, string | null], InventoryRow>(`
    SELECT
      e.id,
      e.kind,
      e.name,
      f.path AS file,
      e.span_start AS spanStart,
      e.span_end AS spanEnd,
      COUNT(fi.finding_id) AS findingCount,
      COALESCE(MAX(fi.risk), 0) AS maxRisk
    FROM entities e
    JOIN files f ON f.id = e.file_id
    LEFT JOIN findings fi ON fi.entity_id = e.id
    WHERE (? IS NULL OR e.kind = ?)
    GROUP BY e.id, e.kind, e.name, f.path, e.span_start, e.span_end
    ORDER BY maxRisk DESC, findingCount DESC, f.path ASC, e.name ASC, e.id ASC
  `).all(kind ?? null, kind ?? null) as InventoryRow[];

  return rows.map((row) => ({
    ...row,
    id: Number(row.id),
    spanStart: Number(row.spanStart),
    spanEnd: Number(row.spanEnd),
    findingCount: Number(row.findingCount),
    maxRisk: Number(row.maxRisk),
  }));
}

/** Produce the compact orientation data that a migration agent needs after a sweep. */
export function buildAgentBrief(db: Database): AgentBrief {
  const summary = db.prepare<[], { files: number; entities: number; findings: number }>(`
    SELECT
      (SELECT COUNT(*) FROM files) AS files,
      (SELECT COUNT(*) FROM entities) AS entities,
      (SELECT COUNT(*) FROM findings) AS findings
  `).get();
  const priorityTargets = listInventory(db).slice(0, 10);
  const firstTarget = priorityTargets[0];

  return {
    summary: {
      files: Number(summary?.files ?? 0),
      entities: Number(summary?.entities ?? 0),
      findings: Number(summary?.findings ?? 0),
    },
    priorityTargets,
    nextCommands: firstTarget
      ? [
          `dewebix analyze component ${firstTarget.id}`,
          `dewebix analyze blast-radius ${firstTarget.id}`,
          'dewebix plan --waves',
        ]
      : ['dewebix inventory', 'dewebix plan --waves'],
  };
}

/** Convert the persisted dependency graph into migration-plan nodes. */
export function loadPlanNodes(db: Database): WaveNode[] {
  const entities = db.prepare<[], { id: number; kind: string }>(
    'SELECT id, kind FROM entities ORDER BY id ASC',
  ).all() as Array<{ id: number; kind: string }>;
  const dependencies = db.prepare<[], { srcEntity: number; dstEntity: number }>(`
    SELECT src_entity AS srcEntity, dst_entity AS dstEntity
    FROM relations
    WHERE src_entity IS NOT NULL AND dst_entity IS NOT NULL
      AND kind IN ('references', 'binds', 'syncs_with', 'contains')
    ORDER BY src_entity ASC, dst_entity ASC
  `).all() as Array<{ srcEntity: number; dstEntity: number }>;
  const depsBySource = new Map<number, string[]>();

  for (const { srcEntity, dstEntity } of dependencies) {
    const deps = depsBySource.get(srcEntity) ?? [];
    deps.push(String(dstEntity));
    depsBySource.set(srcEntity, deps);
  }

  return entities.map((entity) => ({
    id: String(entity.id),
    deps: [...new Set(depsBySource.get(entity.id) ?? [])].sort(),
    kind: entity.kind,
  }));
}
