/**
 * dewebix analyze styles — Webix CSS style-coupling report
 * Per docs/m2-analyzers-suite-completion/phase-3c-styles-analyzer.md
 *
 * Implements §6.5 — global selectors + per-entity scoping.
 *
 * Public API:
 *   buildStylesReport(db, opts?: { forEntity?: string }): StylesReport
 */

import type Database from 'better-sqlite3';
import { resolveTarget } from './target-resolver.js';

// ─── CSS selector ↔ view-type lookup table (mirrors §6.1 heuristic) ────────────

/**
 * Mapping from Webix internal CSS class names to the view types they plausibly target.
 * Documented in module header: "We do not implement the full CSS3 specificity algorithm;
 * this is a Webix-specific subset suitable for ordering and filtering."
 */
const SELECTOR_TO_VIEWS: Readonly<Record<string, readonly string[]>> = {
  webix_hcell:        ['datatable', 'treetable'],
  webix_cell:         ['datatable', 'treetable', 'tree'],
  webix_list_item:    ['list', 'dataview', 'grouplist'],
  webix_tree_branch:  ['tree'],
  webix_tree_leaf:    ['tree'],
  webix_button:       ['button', 'icon', 'segmented'],
  webix_input:        ['text', 'textarea', 'search'],
  webix_form:         ['form'],
  webix_window:       ['window'],
  webix_modal:        ['window', 'popup'],
  webix_tab:          ['tabview', 'tabbar'],
  webix_toolbar:      ['toolbar'],
  webix_pager:        ['pager'],
  webix_layout:       ['rows', 'cols', 'cells'],
  webix_view:         ['*'],
};

// ─── Specificity calculator ────────────────────────────────────────────────────

/**
 * Minimal Webix-style selector specificity calculator.
 *
 * We do not implement the full CSS3 specificity algorithm (a, b, c) tuple;
 * we return a stable integer rank suitable for sorting. Pseudo-class /
 * pseudo-element granularity is intentionally coarse.
 *
 * Rules:
 *   #id  → +100 per match
 *   .class or [attr] → +10 per match
 */
export function computeSpecificity(selector: string): number {
  let s = 0;
  const idMatches = selector.match(/#[\w-]+/g);
  const classMatches = selector.match(/\.[\w-]+/g);
  const attrMatches = selector.match(/\[[^\]]+\]/g);
  if (idMatches) s += idMatches.length * 100;
  if (classMatches) s += classMatches.length * 10;
  if (attrMatches) s += attrMatches.length * 10;
  return s;
}

// ─── Public types ─────────────────────────────────────────────────────────────

export interface StyleReportRow {
  selector: string;
  targets: readonly string[];
  files: string[];
  specificity: number;
  findingIds: string[];
}

export interface StyleReportEntityRow {
  file: string;
  viewType: string;
  configClasses: string[];
  cssSelectors: string[];
}

export interface StylesReport {
  scope: 'all' | { entity: string };
  globalSelectors: StyleReportRow[];
  entityRows: StyleReportEntityRow[];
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

/** Get file path from file_id. */
function filePath(db: Database.Database, fileId: number): string {
  const row = db
    .prepare<[number], { path: string }>(`SELECT path FROM files WHERE id = ?`)
    .get(fileId) as { path: string } | undefined;
  return row?.path ?? `file:${fileId}`;
}

// ─── Main export ─────────────────────────────────────────────────────────────

/**
 * Build the styles report.
 *
 * Algorithm:
 *  1. Pull all WX-CSS-SELECTOR findings.
 *  2. For each finding, look up targets via SELECTOR_TO_VIEWS.
 *  3. Aggregate by selector: distinct files, specificity, finding IDs.
 *  4. Sort globalSelectors by specificity desc, then selector asc.
 *  5. If --for supplied: resolve entity; pull WX-CSS-PROP + WX-VIEW in entity's file;
 *     build entityRows mapping viewType → matching global selectors.
 */
export function buildStylesReport(
  db: Database.Database,
  opts?: { forEntity?: string },
): StylesReport {
  const warnings: Array<{ code: string; message: string }> = [];

  // Step 1: pull all WX-CSS-SELECTOR findings.
  const cssSelectorFindings = db
    .prepare<[], {
      finding_id: string;
      file_id: number;
      data_json: string;
      snippet: string;
    }>(
      `SELECT finding_id, file_id, data_json, snippet FROM findings WHERE rule = 'WX-CSS-SELECTOR'`,
    )
    .all() as Array<{
      finding_id: string;
      file_id: number;
      data_json: string;
      snippet: string;
    }>;

  // Step 2: build global selectors map.
  const selectorMap = new Map<string, StyleReportRow>();

  for (const finding of cssSelectorFindings) {
    const data = tryParseJson<{ selector?: string; targets?: string[] }>(finding.data_json);
    const selector = data?.selector ?? finding.snippet;

    if (!selector) continue;

    // Look up targets via SELECTOR_TO_VIEWS.
    // Match any class token in the selector against the known CSS class table.
    const matchedViews: string[] = [];
    for (const [cls, views] of Object.entries(SELECTOR_TO_VIEWS)) {
      if (selector.includes(cls)) {
        matchedViews.push(...views);
      }
    }

    const targets = [...new Set(matchedViews)];

    // Emit UNMAPPED_SELECTOR warning for selectors that start with 'webix_'
    // but don't match any known SELECTOR_TO_VIEWS entry.
    if (
      targets.length === 0 &&
      (selector.startsWith('.webix_') || selector.startsWith('#webix_') ||
        selector.startsWith('webix_'))
    ) {
      warnings.push({
        code: 'UNMAPPED_SELECTOR',
        message: `Selector '${selector}' starts with 'webix_' but has no known view type mapping.`,
      });
    }

    if (!selectorMap.has(selector)) {
      selectorMap.set(selector, {
        selector,
        targets,
        files: [],
        specificity: computeSpecificity(selector),
        findingIds: [],
      });
    }

    const row = selectorMap.get(selector)!;
    const path = filePath(db, finding.file_id);
    if (!row.files.includes(path)) {
      row.files.push(path);
    }
    if (!row.findingIds.includes(finding.finding_id)) {
      row.findingIds.push(finding.finding_id);
    }
  }

  // Step 3: sort by specificity desc, then selector asc (deterministic).
  const globalSelectors = [...selectorMap.values()].sort((a, b) => {
    if (b.specificity !== a.specificity) return b.specificity - a.specificity;
    return a.selector.localeCompare(b.selector);
  });

  // Step 4: entity rows (if --for is supplied).
  const entityRows: StyleReportEntityRow[] = [];

  if (opts?.forEntity) {
    const target = resolveTarget(db, opts.forEntity);
    if (target.kind === 'entity') {
      const entityFileId = target.fileId;
      const entityFilePath = filePath(db, entityFileId);

      // Pull WX-CSS-PROP findings in entity's file.
      const cssPropFindings = db
        .prepare<[number], { data_json: string }>(
          `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-CSS-PROP'`,
        )
        .all(entityFileId) as Array<{ data_json: string }>;

      // Pull WX-VIEW findings in entity's file.
      const viewFindings = db
        .prepare<[number], { data_json: string }>(
          `SELECT data_json FROM findings WHERE file_id = ? AND rule = 'WX-VIEW'`,
        )
        .all(entityFileId) as Array<{ data_json: string }>;

      // Collect view types and config classes.
      const viewTypes = new Set<string>();
      const configClasses: string[] = [];

      for (const vf of viewFindings) {
        const data = tryParseJson<{ viewType?: string }>(vf.data_json);
        if (data?.viewType) viewTypes.add(data.viewType);
      }

      for (const cf of cssPropFindings) {
        const data = tryParseJson<{ skinName?: string | null }>(cf.data_json);
        if (data?.skinName) configClasses.push(data.skinName);
      }

      // For each view type, find global selectors that target it.
      for (const viewType of viewTypes) {
        const matchingSelectors = globalSelectors
          .filter((row) =>
            row.targets.includes(viewType) || row.targets.includes('*'),
          )
          .map((row) => row.selector);

        if (matchingSelectors.length > 0) {
          entityRows.push({
            file: entityFilePath,
            viewType,
            configClasses,
            cssSelectors: matchingSelectors,
          });
        }
      }
    }
  }

  return {
    scope: opts?.forEntity ? { entity: opts.forEntity } : 'all',
    globalSelectors,
    entityRows,
    warnings,
  };
}
