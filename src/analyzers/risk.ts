/**
 * dewebix analyze risk — risk assessment on files / entities
 * Per docs/m2-analyzers-suite-completion/phase-3e-risk-analyzer.md §3e.3
 *
 * Combines factors.ts and file-rollup.ts into a single analyzer with two modes:
 *   - File mode: rollupFileRisk from file-level findings
 *   - Entity mode: computeRisk from entity-level findings
 */

import type Database from 'better-sqlite3';
import { computeRisk, explainFactors, type FactorContext } from '../risk/factors.js';
import { rollupFileRisk, classifyBand, type FileRollup, type FileRollupContext } from '../risk/file-rollup.js';


// ─── Public types ─────────────────────────────────────────────────────────────

export interface RiskAnalyzerResult {
  scope: 'file' | 'entity';
  fileRisk: FileRollup | null;
  entityRisk: {
    factorTokens: string[];
    score: 0 | 1 | 2 | 3 | 4 | 5;
    band: 'low' | 'medium' | 'high' | 'critical';
  } | null;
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


/** Count findings by rule in a file. */
function countFindingsByRule(
  db: Database.Database,
  fileId: number,
): Record<string, number> {
  const rows = db
    .prepare<[number], { rule: string; cnt: number }>(
      `SELECT rule, COUNT(*) as cnt FROM findings WHERE file_id = ? GROUP BY rule`,
    )
    .all(fileId) as Array<{ rule: string; cnt: number }>;

  const result: Record<string, number> = {};
  for (const row of rows) {
    result[row.rule] = row.cnt;
  }
  return result;
}

// ─── Main exports ─────────────────────────────────────────────────────────────

/**
 * Build risk assessment for a file.
 *
 * Counts findings by rule; assembles FileRollupContext; calls rollupFileRisk.
 */
export function buildRiskForFile(
  db: Database.Database,
  filePath: string,
): RiskAnalyzerResult {
  // Resolve file path to file_id.
  const fileRow = db
    .prepare<[string], { id: number; path: string }>(
      `SELECT id, path FROM files WHERE path = ?`,
    )
    .get(filePath) as { id: number; path: string } | undefined;

  if (!fileRow) {
    // Try partial match.
    const partial = db
      .prepare<[string], { id: number; path: string }>(
        `SELECT id, path FROM files WHERE path LIKE ? LIMIT 1`,
      )
      .get(`%${filePath}`) as { id: number; path: string } | undefined;

    if (!partial) {
      return { scope: 'file', fileRisk: null, entityRisk: null };
    }
    return buildRiskForFile(db, partial.path);
  }

  const fileId = fileRow.id;
  const ruleCounts = countFindingsByRule(db, fileId);

  // Build FileRollupContext from rule counts.
  const ctx: FileRollupContext = {
    directWebixUiLayout: (ruleCounts['WX-LAYOUT'] ?? 0) > 0,
    nestedLayoutContainers: (ruleCounts['WX-LAYOUT'] ?? 0) > 1,
    protoUiCount: ruleCounts['WX-PROTO'] ?? 0,
    globalDollarRefs: ruleCounts['WX-ID-REF'] ?? 0,
    webixEventApiUsage: (ruleCounts['WX-EVENT'] ?? 0) > 0,
    dataLoadingSignals: (ruleCounts['WX-PROXY-URL'] ?? 0) > 0 || (ruleCounts['WX-AJAX'] ?? 0) > 0,
    cssInternalTargets: ruleCounts['WX-CSS-SELECTOR'] ?? 0,
    reactWrapperAroundWebix: false,  // WX-WRAPPER with React heuristics deferred
    imperativeDomNearWebix: false,   // deferred
    unknownDynamicConfig: false,     // deferred
    fileHasTests: false,             // deferred
    webixIsolatedBehindBoundary: false,  // deferred
    dataFetchAlreadyAbstracted: false,   // deferred
    stylingAlreadyExternalized: false,    // deferred
  };

  const signalCounts: FileRollup['signalCounts'] = {
    protoUiCount: ruleCounts['WX-PROTO'] ?? 0,
    webixUiCount: ruleCounts['WX-LAYOUT'] ?? 0,
    wrapperCount: ruleCounts['WX-WRAPPER'] ?? 0,
    layoutDepth: Math.min(ruleCounts['WX-LAYOUT'] ?? 0, 10),
    dataProxyCount: ruleCounts['WX-PROXY-URL'] ?? 0,
    styleHookCount: ruleCounts['WX-CSS-PROP'] ?? 0,
    eventCount: ruleCounts['WX-EVENT'] ?? 0,
  };

  const fileRisk = rollupFileRisk(filePath, ctx, signalCounts);

  return { scope: 'file', fileRisk, entityRisk: null };
}

/**
 * Build risk assessment for an entity.
 *
 * Collects entity's findings; assembles FactorContext; calls computeRisk.
 */
export function buildRiskForEntity(
  db: Database.Database,
  entityId: number,
): RiskAnalyzerResult | null {
  // Resolve entity.
  const entityRow = db
    .prepare<[number], { id: number; name: string; file_id: number; kind: string }>(
      `SELECT id, name, file_id, kind FROM entities WHERE id = ?`,
    )
    .get(entityId) as { id: number; name: string; file_id: number; kind: string } | undefined;

  if (!entityRow) return null;

  const fileId = entityRow.file_id;
  const ruleCounts = countFindingsByRule(db, fileId);

  // Check for WX-WRAPPER findings to determine wrapper level.
  const wrapperFindings = db
    .prepare<[number], { data_json: string }>(
      `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-WRAPPER'`,
    )
    .all(fileId) as Array<{ data_json: string }>;

  let wrapperLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'unknown' | null = null;
  for (const wf of wrapperFindings) {
    const data = tryParseJson<{ heuristics?: string[] }>(wf.data_json);
    const heuristics: string[] = data?.heuristics ?? [];
    if (heuristics.includes('useImperativeHandle')) {
      wrapperLevel = 'L1';
      break;  // L1 takes priority
    }
  }

  // Determine external ref file count from WX-ID-REF findings in OTHER files.
  const externalRefs = db
    .prepare<[number], { file_id: number }>(
      `SELECT DISTINCT file_id FROM findings WHERE file_id != ? AND rule = 'WX-ID-REF'`,
    )
    .all(fileId) as Array<{ file_id: number }>;

  // Check for WX-PROTO findings.
  const hasProto = (ruleCounts['WX-PROTO'] ?? 0) > 0;

  // Check for WX-CSS-SELECTOR targeting this entity's view type.
  const hasCssInternal = (ruleCounts['WX-CSS-SELECTOR'] ?? 0) > 0;

  // Check for WX-LAYOUT with hazards.
  const hasLayoutHazard = (ruleCounts['WX-LAYOUT'] ?? 0) > 0;

  // Check for dynamic WX-ID-REF findings.
  const idRefFindings = db
    .prepare<[number], { data_json: string }>(
      `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-ID-REF'`,
    )
    .all(fileId) as Array<{ data_json: string }>;

  let hasDynamicIdRef = false;
  for (const ref of idRefFindings) {
    const data = tryParseJson<{ dynamic?: boolean }>(ref.data_json);
    if (data?.dynamic === true) {
      hasDynamicIdRef = true;
      break;
    }
  }

  // Check for WX-TEMPLATE with embedded handlers.
  const hasTemplateHandler = (ruleCounts['WX-TEMPLATE'] ?? 0) > 0;

  const ctx: FactorContext = {
    hasProtoLifecycleOverride: hasProto,
    wrapperLevel,
    externalRefFileCount: externalRefs.length,
    syncChainCrossModuleEdges: 0,  // WX-DP/SYNC/BIND not yet shipped
    hasCustomProxyTransform: (ruleCounts['WX-PROXY-DEF'] ?? 0) > 0,
    hasCssInternalSelector: hasCssInternal,
    hasLayoutHazard,
    hasDynamicIdRef,
    hasTemplateEmbeddedHandler: hasTemplateHandler,
  };

  const score = computeRisk(ctx);
  const factorTokens = explainFactors(ctx);

  // Map 0..5 to band.
  const scoreX100 = score * 20;  // 0→0, 5→100
  const band = classifyBand(scoreX100);

  return {
    scope: 'entity',
    fileRisk: null,
    entityRisk: { factorTokens, score, band },
  };
}
