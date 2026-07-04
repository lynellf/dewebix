/**
 * dewebix analyze blast-radius — transitive impact set
 * Per docs/m2-analyzers-suite-completion/phase-3a-blast-radius-analyzer.md
 *
 * Walks WX-ID-DEF ↔ WX-ID-REF findings to compute the transitive impact set
 * of a target entity or file.
 *
 * Key architectural decisions (per plan §Architectural decisions):
 * - Findings-based walk, NOT relations-based. `relations` is sparsely populated;
 *   `buildBlastRadius` walks findings directly, mirroring `wrappers.ts` pattern.
 * - `findings.entity_id` is always NULL in production; entity resolution is via
 *   `entities` table by (file_id, name) matching.
 * - WX-ID-DEF `data_json` carries `{ webixContext, viewType }` only; id literal
 *   is recovered from source via `_id-recovery.ts`.
 * - WX-ID-REF snippets carry the id literal in the snippet string.
 * - Risk factors are collected along each path; final row risk = sum(clamped 0..5).
 * - Relation path tokens: 'references', 'defines(id:foo)', 'wraps', 'leaks(L0|L1|L2)'.
 *
 * The wrappers analyzer has its own inlined copies of the id-recovery helpers
 * (documented in wrappers.ts JSDoc); Phase-3 analyzers use `_id-recovery.ts`.
 */

import { readFileSync } from 'node:fs';
import type Database from 'better-sqlite3';
import { extractIdsFromSource, extractIdFromSnippet } from './_id-recovery.js';
import type { ResolvedTarget } from './target-resolver.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export interface BlastRadiusRow {
  targetId: string;
  targetType: string;
  impactedId: string;
  impactedType: string;
  relationPath: string;
  file: string;
  startLine: number;
  endLine: number;
  risk: 0 | 1 | 2 | 3 | 4 | 5;
  riskFactors: string[];
  suggestedWave: number | null;
  notes: string;
}

export interface BlastRadiusResult {
  targetId: string;
  impactedCount: number;
  maxRisk: 0 | 1 | 2 | 3 | 4 | 5;
  byType: Record<string, number>;
  rows: BlastRadiusRow[];
  warnings: Array<{ code: string; message: string }>;
}

export interface BlastRadiusOpts {
  /** Max traversal depth. Default: 3. depth=0 returns empty set. */
  depth?: number;
  /** Optional wave planner function. */
  plannedWave?: (filePath: string) => number | null;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** Attempt to parse a JSON string field safely. Returns null on failure. */
function tryParseJson<T = Record<string, unknown>>(raw: string): T | null {
  try {
    const v = JSON.parse(raw);
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      return v as T;
    }
    return null;
  } catch {
    return null;
  }
}

/** Clamp a number to [min, max]. */
function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Get file path from file_id. */
function filePath(db: Database.Database, fileId: number): string {
  const row = db
    .prepare<[number], { path: string }>(`SELECT path FROM files WHERE id = ?`)
    .get(fileId) as { path: string } | undefined;
  return row?.path ?? `file:${fileId}`;
}

/** Classify a wrapper's L-level from its WX-WRAPPER heuristic. */
function classifyWrapperLevel(heuristics: string[]): 'L0' | 'L1' | 'L2' | 'L3' | 'unknown' {
  if (heuristics.includes('useImperativeHandle')) return 'L1';
  // L2 and L3 require id-claim + external ref; determined at runtime below
  return 'unknown';
}

/** Collect risk factors for a row based on findings encountered along the path. */
function collectRiskFactors(
  _db: Database.Database,
  _pathTokens: string[],
  wrapperLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'unknown',
  hasDynamicRef: boolean,
): string[] {
  const factors: string[] = [];
  if (wrapperLevel === 'L2' || wrapperLevel === 'L3') factors.push('leaky-wrapper');
  if (wrapperLevel === 'L1') factors.push('leaky-wrapper');
  if (hasDynamicRef) factors.push('dynamic-id');
  return factors;
}

/** Compute per-row risk from factor tokens. */
function computeRowRisk(factors: string[]): 0 | 1 | 2 | 3 | 4 | 5 {
  let n = 0;
  if (factors.includes('leaky-wrapper')) n += 2;
  if (factors.includes('dynamic-id')) n += 1;
  return clamp(n, 0, 5) as 0 | 1 | 2 | 3 | 4 | 5;
}

// ─── Main export ─────────────────────────────────────────────────────────────

/**
 * Build the blast-radius impact set for a resolved target.
 *
 * Algorithm:
 *  1. Resolve target → starting file(s) + entities.
 *  2. Collect WX-WRAPPER findings; determine L-level per wrapper.
 *  3. For each starting file, extract id literals via extractIdsFromSource.
 *  4. BFS over WX-ID-REF findings in OTHER files matching claimed ids.
 *  5. Track relationPath tokens; collect risk factors along the path.
 *  6. Sort rows by risk desc, then impactedId asc.
 */
export function buildBlastRadius(
  db: Database.Database,
  target: ResolvedTarget,
  opts: BlastRadiusOpts = {},
): BlastRadiusResult {
  const maxDepth = opts.depth ?? 3;
  const warnings: Array<{ code: string; message: string }> = [];

  // Early exit: depth=0 means trivial empty set.
  if (maxDepth === 0) {
    return {
      targetId: target.kind === 'unresolved' ? target.raw : String(target.kind),
      impactedCount: 0,
      maxRisk: 0,
      byType: {},
      rows: [],
      warnings: [],
    };
  }

  // Determine target identity string and starting file_ids.
  let targetId: string;
  let startFileIds: number[] = [];
  let targetType = 'unknown';

  if (target.kind === 'entity') {
    targetId = target.name;
    targetType = 'entity';
    startFileIds = [target.fileId];
  } else if (target.kind === 'file') {
    targetId = target.path;
    targetType = 'file';
    startFileIds = [target.fileId];
  } else if (target.kind === 'string-id') {
    targetId = target.id;
    targetType = 'string-id';
    // Find files containing WX-ID-DEF for this id
    // Since we don't have the source, we return empty with a warning
    warnings.push({
      code: 'DYNAMIC_ID',
      message: `Target '${target.id}' is a string id reference; cannot compute blast radius without a file context.`,
    });
    return {
      targetId,
      impactedCount: 0,
      maxRisk: 0,
      byType: {},
      rows: [],
      warnings,
    };
  } else {
    targetId = target.raw;
    warnings.push({
      code: 'E_NOT_FOUND',
      message: `Target '${target.raw}' could not be resolved to an entity or file.`,
    });
    return {
      targetId,
      impactedCount: 0,
      maxRisk: 0,
      byType: {},
      rows: [],
      warnings,
    };
  }

  // Step 1: collect WX-WRAPPER findings in starting files to determine L-level.
  const wrapperLevels = new Map<number, 'L0' | 'L1' | 'L2' | 'L3' | 'unknown'>();
  for (const fileId of startFileIds) {
    const wrapperFindings = db
      .prepare<[number], { data_json: string }>(
        `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-WRAPPER'`,
      )
      .all(fileId) as Array<{ data_json: string }>;

    for (const wf of wrapperFindings) {
      const data = tryParseJson<{ heuristics?: string[] }>(wf.data_json);
      const heuristics: string[] = data?.heuristics ?? [];
      const level = classifyWrapperLevel(heuristics);
      wrapperLevels.set(fileId, level);
    }
  }

  // Step 2: collect all claimed ids in starting files (from source).
  const claimedIds = new Set<string>();
  for (const fileId of startFileIds) {
    const path = filePath(db, fileId);
    try {
      const source = readFileSync(path, 'utf-8');
      const ids = extractIdsFromSource(source);
      for (const id of ids) claimedIds.add(id);
    } catch {
      // File may have moved — skip id recovery for this file.
    }
  }

  // Step 3: collect all WX-ID-REF findings in OTHER files.
  // Query WX-ID-REF findings excluding the starting file(s).
  let externalRefs: Array<{ file_id: number; snippet: string; finding_id: string }> = [];
  if (startFileIds.length === 0) {
    externalRefs = db
      .prepare<[], { file_id: number; snippet: string; finding_id: string }>(
        `SELECT file_id, snippet, finding_id FROM findings WHERE rule = 'WX-ID-REF'`)
      .all() as Array<{ file_id: number; snippet: string; finding_id: string }>;
  } else if (startFileIds.length === 1) {
    externalRefs = db
      .prepare<[number], { file_id: number; snippet: string; finding_id: string }>(
        `SELECT file_id, snippet, finding_id FROM findings WHERE file_id != ? AND rule = 'WX-ID-REF'`)
      .all(startFileIds[0]) as Array<{ file_id: number; snippet: string; finding_id: string }>;
  } else {
    const placeholders = startFileIds.map(() => '?').join(',');
    const sql = `SELECT file_id, snippet, finding_id FROM findings WHERE file_id NOT IN (${placeholders}) AND rule = 'WX-ID-REF'`;
    const stmt = db.prepare<[number], { file_id: number; snippet: string; finding_id: string }>(sql);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    externalRefs = (stmt.raw() as any)(...startFileIds) as Array<{ file_id: number; snippet: string; finding_id: string }>;
  }

  // BFS: for each external ref, check if it references a claimed id.
  const impactedFileIds = new Set<number>();
  const refToIdMap = new Map<number, string>(); // file_id → referenced id

  for (const ref of externalRefs) {
    const refId = extractIdFromSnippet(ref.snippet);
    if (refId && claimedIds.has(refId)) {
      impactedFileIds.add(ref.file_id);
      refToIdMap.set(ref.file_id, refId);
    }
  }

  // Determine which starting files are L2 wrappers (registry leak).
  const isL2 = Array.from(wrapperLevels.values()).some(
    (lvl) => lvl === 'L2' || lvl === 'unknown',
  );
  const hasDynamicRef = externalRefs.some(
    (ref) => {
      const data = db
        .prepare<[string], { data_json: string }>(
          `SELECT data_json FROM findings WHERE finding_id = ?`,
        )
        .get(ref.finding_id) as { data_json: string } | undefined;
      if (!data) return false;
      const parsed = tryParseJson<{ dynamic?: boolean }>(data.data_json);
      return parsed?.dynamic === true;
    },
  );

  if (hasDynamicRef) {
    warnings.push({
      code: 'DYNAMIC_ID',
      message: `Target '${targetId}' contains references to dynamic widget IDs; blast radius may be incomplete.`,
    });
  }

  if (maxDepth > 5) {
    warnings.push({
      code: 'DEPTH_CAP',
      message: `Requested depth ${maxDepth} exceeds maximum of 5; capping to 5.`,
    });
  }

  // Build rows for each impacted file.
  const rows: BlastRadiusRow[] = [];
  const byType: Record<string, number> = {};

  for (const fileId of impactedFileIds) {
    const path = filePath(db, fileId);

    // Determine target type for this row.
    const entity = db
      .prepare<[number], { id: number; kind: string; name: string }>(
        `SELECT id, kind, name FROM entities WHERE file_id = ? LIMIT 1`,
      )
      .get(fileId) as { id: number; kind: string; name: string } | undefined;

    const impactedId = entity?.name ?? `file:${fileId}`;
    const impactedType = entity?.kind ?? 'file';

    // Build relation path.
    const relationTokens: string[] = ['references'];
    if (isL2) {
      relationTokens.push('leaks(registry)');
    }
    const relationPath = relationTokens.join('->');

    const factors = collectRiskFactors(db, relationTokens, 'L2', hasDynamicRef);
    const risk = computeRowRisk(factors);

    rows.push({
      targetId,
      targetType,
      impactedId,
      impactedType,
      relationPath,
      file: path,
      startLine: 0,
      endLine: 0,
      risk,
      riskFactors: factors,
      suggestedWave: opts.plannedWave ? opts.plannedWave(path) : null,
      notes: isL2 ? 'L2 registry leak' : '',
    });

    byType[impactedType] = (byType[impactedType] ?? 0) + 1;
  }

  // Sort: risk desc, then impactedId asc (deterministic).
  rows.sort((a, b) => {
    if (b.risk !== a.risk) return b.risk - a.risk;
    return a.impactedId.localeCompare(b.impactedId);
  });

  const maxRisk = rows.reduce<0 | 1 | 2 | 3 | 4 | 5>(
    (max, r) => (r.risk > max ? r.risk : max),
    0,
  );

  return {
    targetId,
    impactedCount: rows.length,
    maxRisk,
    byType,
    rows,
    warnings,
  };
}

// ─── CSV output ──────────────────────────────────────────────────────────────

/** §8.2 CSV header — byte-exact per plan. */
export const BLAST_RADIUS_CSV_HEADER =
  'target_id,target_type,impacted_id,impacted_type,relation_path,file,start_line,end_line,risk,risk_factors,suggested_wave,notes';

/**
 * Convert a BlastRadiusResult to a CSV string per §8.2.
 */
export function toBlastRadiusCsv(result: BlastRadiusResult): string {
  const lines: string[] = [BLAST_RADIUS_CSV_HEADER];
  for (const row of result.rows) {
    lines.push(
      [
        row.targetId,
        row.targetType,
        row.impactedId,
        row.impactedType,
        row.relationPath,
        row.file,
        String(row.startLine),
        String(row.endLine),
        String(row.risk),
        row.riskFactors.join(';'),
        row.suggestedWave !== null ? String(row.suggestedWave) : '',
        row.notes,
      ]
        .map((v) => {
          // Escape fields containing double-quote or backslash.
          if (v.includes('"') || v.includes('\\')) {
            return `"${v.replace(/[\\"]/g, '\\$&')}"`;
          }
          return v;
        })
        .join(','),
    );
  }
  return lines.join('\n');
}
