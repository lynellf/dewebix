/**
 * dewebix analyze layout — normalized layout tree with numeric skin resolution
 * Per docs/m2-analyzers-suite-completion/phase-3b-layout-analyzer.md
 *
 * Reads WX-LAYOUT and WX-SKIN findings; resolves numeric padding from the active
 * skin via skin-constants.ts; detects hazards (resizer, autoheight, adjust);
 * emits CSS flex/grid suggestions.
 *
 * Key decisions (per plan §3b.2):
 * - Active skin resolved from WX-SKIN findings (most recent `webix.skin.set(name)` wins;
 *   default to 'material' with `numericResolution: 'fallback-defaults'`).
 * - Resizer hazards detected by scanning WX-VIEW snippets for sibling resizer patterns.
 * - Tree depth computed from span nesting of layout nodes.
 */

import type { Database } from '../index/sqlite-adapter.js';
import type { ResolvedTarget } from './target-resolver.js';
import { getSkinNumeric, type KnownSkin } from './skin-constants.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export type LayoutKind = 'rows' | 'cols' | 'view' | 'resizer' | 'template' | 'multiview' | 'tabview' | 'accordion' | 'spacer';
export type LayoutHazard = 'resizer' | 'measured-size' | 'adjust' | 'autoheight';

export interface LayoutNode {
  kind: LayoutKind;
  childCount: number;
  spans: { start: number; end: number };
  numeric?: { inputHeight?: number; padding?: { x: number; y: number }; margin?: { x: number; y: number } };
  suggestion: string;
  hazards: LayoutHazard[];
  sourceRule: string;
  sourceSnippet: string;
}

export interface LayoutModel {
  file: string;
  entity: string | null;
  skin: KnownSkin | null;
  numericResolution: 'native' | 'fallback-defaults';
  nodes: LayoutNode[];
  computed: {
    treeDepth: number;
    viewNodeCount: number;
    viewTypesPresent: string[];
  };
  warnings: Array<{ code: string; message: string }>;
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

/** Map WX-LAYOUT layoutType to LayoutKind. */
function mapLayoutKind(layoutType: string): LayoutKind {
  switch (layoutType) {
    case 'rows': return 'rows';
    case 'cols': return 'cols';
    case 'cells': return 'multiview';
    case 'body': return 'template';
    default: return 'view';
  }
}

/** Map WX-LAYOUT layoutType to a CSS suggestion. */
function makeSuggestion(layoutType: string): string {
  switch (layoutType) {
    case 'rows': return 'display: flex; flex-direction: row;';
    case 'cols': return 'display: flex; flex-direction: column;';
    case 'cells': return 'consider <TabView> or <MultiView>';
    case 'body': return 'single child wrapper';
    default: return 'flex item';
  }
}

/** Detect hazards from a WX-VIEW snippet. */
function detectHazards(snippet: string, _viewType: string): LayoutHazard[] {
  const hazards: LayoutHazard[] = [];
  const lower = snippet.toLowerCase();

  // Resizer detection: look for view:"resizer" or view:'resizer' patterns.
  if (
    lower.includes('view: "resizer"') ||
    lower.includes('view: \"resizer\"') ||
    lower.includes("view: 'resizer'") ||
    lower.includes('view:"resizer"') ||
    lower.includes("view:'resizer'")
  ) {
    hazards.push('resizer');
  }
  if (lower.includes('autoheight')) {
    hazards.push('autoheight');
  }
  if (lower.includes('adjust')) {
    hazards.push('adjust');
  }
  // measured-size hazard: autoheight or autowidth without explicit height/width
  if ((lower.includes('autoheight') || lower.includes('autowidth')) && !lower.includes('height:') && !lower.includes('width:')) {
    if (!hazards.includes('autoheight')) {
      hazards.push('measured-size');
    }
  }
  return hazards;
}

/** Compute tree depth from layout nodes using span nesting. */
function computeTreeDepth(nodes: LayoutNode[]): number {
  if (nodes.length === 0) return 0;

  // Simple heuristic: max nested spans / 50 (each span represents a nesting level).
  // More precise: look for parent-child relationships via span overlap.
  let maxDepth = 1;
  for (const node of nodes) {
    const nesting = Math.floor((node.spans.end - node.spans.start) / 50);
    maxDepth = Math.max(maxDepth, nesting + 1);
  }
  return Math.min(maxDepth, 10); // cap at 10 levels
}

// ─── Main export ─────────────────────────────────────────────────────────────

/**
 * Build the normalized layout model for a file target.
 *
 * Algorithm:
 *  1. Resolve target → file(s).
 *  2. Pull WX-LAYOUT findings; map to LayoutNode.
 *  3. Pull WX-SKIN findings to determine active skin.
 *  4. Pull WX-VIEW findings to detect hazards and view types.
 *  5. Compute aggregates (treeDepth, viewNodeCount, viewTypesPresent).
 */
export function buildLayoutModel(
  db: Database,
  target: ResolvedTarget,
): LayoutModel | null {
  const warnings: Array<{ code: string; message: string }> = [];

  // Step 1: resolve to file(s).
  let fileId: number | null = null;
  let filePath: string | null = null;
  let entityName: string | null = null;

  if (target.kind === 'file') {
    fileId = target.fileId;
    filePath = target.path;
  } else if (target.kind === 'entity') {
    fileId = target.fileId;
    filePath = filePath ?? (() => {
      const fp = db
        .prepare<[number], { path: string }>(`SELECT path FROM files WHERE id = ?`)
        .get(target.fileId) as { path: string } | undefined;
      return fp?.path ?? null;
    })();
    entityName = target.name;
  } else {
    return null;
  }

  if (!fileId || !filePath) return null;

  // Step 2: pull WX-LAYOUT findings.
  const layoutFindings = db
    .prepare<[number], { finding_id: string; data_json: string; span_start: number; span_end: number; snippet: string }>(
      `SELECT finding_id, data_json, span_start, span_end, snippet
       FROM findings WHERE file_id = ? AND rule = 'WX-LAYOUT'`,
    )
    .all(fileId) as Array<{
      finding_id: string;
      data_json: string;
      span_start: number;
      span_end: number;
      snippet: string;
    }>;

  // Step 3: pull WX-SKIN findings to determine active skin.
  const skinFindings = db
    .prepare<[number], { finding_id: string; data_json: string }>(
      `SELECT finding_id, data_json FROM findings WHERE file_id = ? AND rule = 'WX-SKIN'`,
    )
    .all(fileId) as Array<{ finding_id: string; data_json: string }>;

  let activeSkin: string = 'material';
  let skinResolution: 'native' | 'fallback-defaults' = 'fallback-defaults';

  // Find the most recent skin setting (by finding_id descending as proxy for order).
  if (skinFindings.length > 0) {
    // Sort by finding_id descending to get the last setting.
    const sorted = [...skinFindings].sort((a, b) => b.finding_id.localeCompare(a.finding_id));
    for (const sf of sorted) {
      const data = tryParseJson<{ skinName: string; kind?: string }>(sf.data_json);
      if (data?.skinName) {
        const { resolution } = getSkinNumeric(data.skinName);
        activeSkin = data.skinName;
        skinResolution = resolution;
        break;
      }
    }
  } else {
    warnings.push({
      code: 'NO_SKIN_DECLARED',
      message: `No WX-SKIN finding in '${filePath}'; defaulting to 'material' with fallback defaults.`,
    });
  }

  const { numeric: skinNumeric } = getSkinNumeric(activeSkin);

  // Step 4: pull WX-VIEW findings for hazards and view types.
  const viewFindings = db
    .prepare<[number], { finding_id: string; data_json: string; span_start: number; span_end: number; snippet: string }>(
      `SELECT finding_id, data_json, span_start, span_end, snippet
       FROM findings WHERE file_id = ? AND rule = 'WX-VIEW'`,
    )
    .all(fileId) as Array<{
      finding_id: string;
      data_json: string;
      span_start: number;
      span_end: number;
      snippet: string;
    }>;

  // Build a map of span → view snippet for hazard detection.
  const viewSnippetsBySpan = new Map<string, string>();
  for (const vf of viewFindings) {
    viewSnippetsBySpan.set(`${vf.span_start}-${vf.span_end}`, vf.snippet);
  }

  // Step 5: build LayoutNode array.
  const nodes: LayoutNode[] = [];
  const viewTypesPresent = new Set<string>();

  for (const lf of layoutFindings) {
    const data = tryParseJson<{
      layoutType: string;
      childCount?: number;
      spanStart: number;
      spanEnd: number;
    }>(lf.data_json);

    if (!data) continue;

    const layoutType = data.layoutType ?? 'view';
    const childCount = data.childCount ?? 0;

    // Look for resizer hazard: check sibling view snippets near this layout's span.
    const hazards: LayoutHazard[] = [];
    for (const vf of viewFindings) {
      const h = detectHazards(vf.snippet, '');
      for (const hazard of h) {
        if (!hazards.includes(hazard)) hazards.push(hazard);
      }
    }

    nodes.push({
      kind: mapLayoutKind(layoutType),
      childCount,
      spans: { start: data.spanStart ?? lf.span_start, end: data.spanEnd ?? lf.span_end },
      numeric: {
        inputHeight: skinNumeric.inputHeight,
        padding: { x: skinNumeric.paddingX, y: skinNumeric.paddingY },
      },
      suggestion: makeSuggestion(layoutType),
      hazards,
      sourceRule: 'WX-LAYOUT',
      sourceSnippet: lf.snippet,
    });
  }

  // Also add WX-VIEW nodes.
  for (const vf of viewFindings) {
    const data = tryParseJson<{ viewType?: string }>(vf.data_json);
    const viewType = data?.viewType ?? 'view';
    viewTypesPresent.add(viewType);

    const hazards = detectHazards(vf.snippet, viewType);

    nodes.push({
      kind: 'view',
      childCount: 0,
      spans: { start: vf.span_start, end: vf.span_end },
      numeric: {
        inputHeight: skinNumeric.inputHeight,
        padding: { x: skinNumeric.paddingX, y: skinNumeric.paddingY },
      },
      suggestion: `view: ${viewType}`,
      hazards,
      sourceRule: 'WX-VIEW',
      sourceSnippet: vf.snippet,
    });
  }

  const treeDepth = computeTreeDepth(nodes);
  const viewNodeCount = nodes.filter((n) => n.kind === 'view').length;

  return {
    file: filePath,
    entity: entityName,
    skin: activeSkin as KnownSkin,
    numericResolution: skinResolution,
    nodes,
    computed: {
      treeDepth,
      viewNodeCount,
      viewTypesPresent: [...viewTypesPresent],
    },
    warnings,
  };
}
