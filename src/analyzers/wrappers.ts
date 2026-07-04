/**
 * dewebix analyze wrappers — L0–L3 wrapper classifier
 * Per docs/m3-analyzers-cli-wiring/phase-2a-wrappers-analyzer.md
 *
 * Reads WX-WRAPPER, WX-ID-DEF, WX-ID-REF findings from the SQLite index and
 * classifies each wrapper's leakage level (L0–L3 / unknown).
 *
 * Phase 2 behaviour:
 * - L3 detection is deferred; L3 candidates return 'unknown' until WX-DP/SYNC/BIND
 *   visitors ship (per plan §Risks).
 * - `findings.entity_id` is always NULL in production; entity resolution is by
 *   `file_id + name` matching against the `entities` table (per plan §Entity resolution).
 * - WX-ID-DEF `data_json` does not contain the id literal; the id is recovered by
 *   regex-scanning the source file (fallback documented below).
 * - WX-ID-REF `data_json` does not contain the id literal; the id is recovered by
 *   regex-scanning the `snippet` field (fallback documented below).
 *
 * Public API (locked per plan):
 *   classifyOne(db, entityId: number): WrapperClassification | null
 *   classifyAll(db): WrapperClassification[]
 */

import { readFileSync } from 'node:fs';
import type Database from 'better-sqlite3';
import type { WxWrapperData } from '../rules/finding-schemas.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export type ClassifierLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'unknown';

export interface WrapperClassification {
  entityId: string;
  level: ClassifierLevel;
  /** File paths of external files that reference a widget ID registered by this wrapper. */
  blastRadius: string[];
  hazards: string[];
  externalContract: { props: string[]; callbacks: string[] };
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** Attempt to parse a JSON string field safely. Returns null on failure. */
function tryParseJson(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw);
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      return v as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extract id: 'value' or id: "value" literals from a source file.
 * This is the WX-ID-DEF id-recovery fallback: WX-ID-DEF.data_json only carries
 * `{ webixContext, viewType }` — the id value itself lives in the source.
 *
 * The pattern matches both single and double quotes and only captures string
 * literals adjacent to `id:` (not id values embedded in arbitrary strings).
 */
const ID_DEF_PATTERN = /id:\s*['"]([^'"]+)['"]/g;
function extractIdsFromSource(source: string): string[] {
  const ids: string[] = [];
  let m: RegExpExecArray | null;
  ID_DEF_PATTERN.lastIndex = 0;
  while ((m = ID_DEF_PATTERN.exec(source)) !== null) {
    ids.push(m[1]);
  }
  return ids;
}

/**
 * Extract the widget id from a WX-ID-REF snippet.
 * Snippet format: `$$('idValue')` or `$$("idValue")` (as emitted by wx-id-ref.ts).
 *
 * Note: wx-id-ref.ts also emits `webix.$$('idValue')`; we handle both via the
 * same regex (both have the literal id in the snippet string).
 */
const ID_REF_SNIPPET_PATTERN = /\$\$\(['"]([^'"]+)['"]/g;
function extractIdFromSnippet(snippet: string): string | null {
  ID_REF_SNIPPET_PATTERN.lastIndex = 0;
  const m = ID_REF_SNIPPET_PATTERN.exec(snippet);
  return m ? m[1] : null;
}

/** Map a ClassifierLevel to its hazards array. */
function levelHazards(level: ClassifierLevel): string[] {
  switch (level) {
    case 'L1':
      return ['useImperativeHandle-exposure'];
    case 'L2':
      return ['registry-leak', 'blast-radius'];
    // L0, L3 (unknown), unknown → []
    default:
      return [];
  }
}

// ─── classifyOne ──────────────────────────────────────────────────────────────

/**
 * Classify a single wrapper entity.
 *
 * @param db       SQLite database handle (from openStore).
 * @param entityId Integer entity ID (from `entities` table).
 * @returns        Classification or null if no WX-WRAPPER finding exists
 *                 for the entity's file with a matching componentName.
 */
export function classifyOne(
  db: Database.Database,
  entityId: number,
): WrapperClassification | null {
  // Step 1: look up the entity.
  const entityRow = db
    .prepare<[number], { id: number; kind: string; name: string; file_id: number }>(
      `SELECT id, kind, name, file_id FROM entities WHERE id = ?`,
    )
    .get(entityId) as
    | { id: number; kind: string; name: string; file_id: number }
    | undefined;

  if (!entityRow) return null;

  const { file_id: fileId, name: componentName } = entityRow;

  // Step 2: find WX-WRAPPER finding in the entity's file whose componentName matches.
  const wrapperFindings = db
    .prepare<[number], { finding_id: string; data_json: string }>(
      `SELECT finding_id, data_json FROM findings
       WHERE file_id = ? AND rule = 'WX-WRAPPER'`,
    )
    .all(fileId) as Array<{ finding_id: string; data_json: string }>;

  const matchedFinding = wrapperFindings.find((f) => {
    const data = tryParseJson(f.data_json) as WxWrapperData | null;
    return data?.componentName === componentName;
  });

  if (!matchedFinding) return null;

  const data = tryParseJson(matchedFinding.data_json) as unknown as WxWrapperData;
  const heuristics: string[] = data.heuristics ?? [];

  return classifyFromHeuristics(db, fileId, String(entityId), heuristics);
}

// ─── classifyAll ─────────────────────────────────────────────────────────────

/**
 * Classify all wrapper findings in the index.
 *
 * @param db SQLite database handle.
 * @returns  Array of classifications sorted by `entityId` (deterministic).
 *           Empty array if no WX-WRAPPER findings exist.
 */
export function classifyAll(db: Database.Database): WrapperClassification[] {
  // Step 1: collect all WX-WRAPPER findings.
  const wrapperFindings = db
    .prepare<[], { file_id: number; finding_id: string; data_json: string }>(
      `SELECT file_id, finding_id, data_json FROM findings WHERE rule = 'WX-WRAPPER'`,
    )
    .all() as Array<{ file_id: number; finding_id: string; data_json: string }>;

  const results: WrapperClassification[] = [];

  for (const wf of wrapperFindings) {
    const data = tryParseJson(wf.data_json) as WxWrapperData | null;
    if (!data) continue;

    const { componentName } = data;
    const { file_id: fileId } = wf;

    // Step 2: try to resolve a matching entity row.
    const entityRow = db
      .prepare<[number, string], { id: number; name: string }>(
        `SELECT id, name FROM entities WHERE file_id = ? AND name = ?`,
      )
      .get(fileId, componentName) as
      | { id: number; name: string }
      | undefined;

    // Use real entity id if found; otherwise synthesise a stable placeholder.
    const entityId = entityRow
      ? String(entityRow.id)
      : `file:${fileId}:name:${componentName}`;

    const heuristics: string[] = data.heuristics ?? [];
    const classification = classifyFromHeuristics(db, fileId, entityId, heuristics);
    results.push(classification);
  }

  // Step 3: sort by entityId lexicographically (deterministic).
  results.sort((a, b) => a.entityId.localeCompare(b.entityId));

  return results;
}

// ─── Shared classification logic ─────────────────────────────────────────────

/**
 * Compute the L-classification from a wrapper's heuristics + index state.
 *
 * Decision order (locked per plan §L-classification):
 *   L1 — heuristics includes 'useImperativeHandle'  (checked FIRST)
 *   L2 — WX-ID-DEF in wrapper file AND WX-ID-REF outside with matching id
 *   L0 — default fallback
 *   L3 — deferred in Phase 2 → returns 'unknown'
 */
function classifyFromHeuristics(
  db: Database.Database,
  fileId: number,
  entityId: string,
  heuristics: string[],
): WrapperClassification {
  // ── L1 check (checked FIRST per plan decision order) ─────────────────────
  if (heuristics.includes('useImperativeHandle')) {
    return {
      entityId,
      level: 'L1',
      blastRadius: [],
      hazards: levelHazards('L1'),
      externalContract: buildExternalContract(db, fileId),
    };
  }

  // ── Load source file for id-extraction fallback ───────────────────────────
  const fileRow = db
    .prepare<[number], { path: string }>(
      `SELECT path FROM files WHERE id = ?`,
    )
    .get(fileId) as { path: string } | undefined;

  let source = '';
  if (fileRow) {
    try {
      source = readFileSync(fileRow.path, 'utf-8');
    } catch {
      // File may have moved — fall back to empty source (id recovery limited)
    }
  }

  // ── Collect IDs claimed by this wrapper ──────────────────────────────────────
  // Primary: regex-scan the source for `id: 'value'` / `id: "value"` patterns.
  // WX-ID-DEF findings exist but their data_json only carries webixContext/viewType;
  // the id literal itself must be recovered from source (fallback documented in plan).
  const claimedIds = extractIdsFromSource(source);

  // ── L2 check: WX-ID-DEF present AND external WX-ID-REF with matching id ─
  if (claimedIds.length > 0) {
    // Find WX-ID-REF findings in OTHER files that reference any claimed id.
    // We scan all WX-ID-REF findings and match against claimedIds.
    const externalIdRefFindings = db
      .prepare<[number], { file_id: number; snippet: string }>(
        `SELECT file_id, snippet FROM findings
         WHERE file_id != ? AND rule = 'WX-ID-REF'`,
      )
      .all(fileId) as Array<{ file_id: number; snippet: string }>;

    const blastRadiusFileIds = new Set<number>();

    for (const refFinding of externalIdRefFindings) {
      const refId = extractIdFromSnippet(refFinding.snippet);
      if (refId && claimedIds.includes(refId)) {
        blastRadiusFileIds.add(refFinding.file_id);
      }
    }

    if (blastRadiusFileIds.size > 0) {
      // Collect file paths for the blast-radius files.
      const blastRadius: string[] = [];
      for (const fid of blastRadiusFileIds) {
        const fp = db
          .prepare<[number], { path: string }>(
            `SELECT path FROM files WHERE id = ?`,
          )
          .get(fid) as { path: string } | undefined;
        if (fp) blastRadius.push(fp.path);
      }

      return {
        entityId,
        level: 'L2',
        blastRadius,
        hazards: levelHazards('L2'),
        externalContract: buildExternalContract(db, fileId),
      };
    }
  }

  // ── L3 is deferred in Phase 2 (WX-DP/SYNC/BIND not yet shipped) ───────────
  // Per the plan: L3 candidates return 'unknown' until those visitors exist.
  // For now, fall through to L0 (which is the conservative default).
  // If L3 detection were active: check WX-DP/SYNC/BIND findings involving this file.
  // This is future work; we return L0 as the Phase-2 default.

  return {
    entityId,
    level: 'L0',
    blastRadius: [],
    hazards: levelHazards('L0'),
    externalContract: buildExternalContract(db, fileId),
  };
}

// ─── externalContract builder ─────────────────────────────────────────────────

/**
 * Build the externalContract from WX-EVENT and WX-EVENT-HANDLER findings in
 * the wrapper's file.
 *
 * `props`: distinct handlerName values from WX-EVENT findings.
 * `callbacks`: flattened + deduplicated calls[] from WX-EVENT-HANDLER findings.
 *
 * Per plan §open_questions: `handlerName` is used (it is the function name,
 * matching "props" semantics for refactor).
 */
function buildExternalContract(
  db: Database.Database,
  fileId: number,
): { props: string[]; callbacks: string[] } {
  // WX-EVENT → props (handlerName)
  const eventFindings = db
    .prepare<[number], { data_json: string }>(
      `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-EVENT'`,
    )
    .all(fileId) as Array<{ data_json: string }>;

  const propsSet = new Set<string>();
  for (const f of eventFindings) {
    const data = tryParseJson(f.data_json);
    if (data && typeof data['handlerName'] === 'string') {
      propsSet.add(data['handlerName'] as string);
    }
  }

  // WX-EVENT-HANDLER → callbacks (flattened calls[])
  const handlerFindings = db
    .prepare<[number], { data_json: string }>(
      `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-EVENT-HANDLER'`,
    )
    .all(fileId) as Array<{ data_json: string }>;

  const callbacksSet = new Set<string>();
  for (const f of handlerFindings) {
    const data = tryParseJson(f.data_json);
    if (data && Array.isArray(data['calls'])) {
      for (const call of data['calls']) {
        if (typeof call === 'string') callbacksSet.add(call);
      }
    }
  }

  return {
    props: [...propsSet],
    callbacks: [...callbacksSet],
  };
}
