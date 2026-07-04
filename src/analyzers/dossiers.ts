/**
 * dewebix analyze component — entity dossier builder
 * Per docs/m4-unblock/phase-3-full-rule-catalog.md §Dossier analyzer
 *
 * Reads a single entity + its files + all findings + relations + wrapper
 * linkage from the SQLite index and produces an EntityDossier (§8.1 shape).
 *
 * Public API (locked per plan):
 *   buildDossier(db, entityId): EntityDossier | null
 *
 * Dependencies: requires the wrappers classifier (§2a) for wrapper linkage.
 */

import type { Database } from '../index/sqlite-adapter.js';
import type { ClassifierLevel } from './wrappers.js';
import type {
  WxEventData,
  WxProtoData,
  WxCssPropData,
  WxSkinData,
  WxWrapperData,
  WxProxyDefData,
} from '../rules/finding-schemas.js';

// ─── Public types ─────────────────────────────────────────────────────────────

/** Subset of EntityKind from src/index/types.ts. */
export type DossierEntityKind =
  | 'view'
  | 'widget_id'
  | 'collection'
  | 'style_rule'
  | 'event_handler'
  | 'jet_view';

export interface DossierConsumedApi {
  fromRule: string;
  snippet: string;
  spanStart: number;
  spanEnd: number;
}

export interface DossierEvent {
  rule: string;
  name: string;
  spanStart: number;
  spanEnd: number;
}

export interface DossierDataLink {
  proxyName: string;
  endpoints: string[];
}

export interface DossierStyleHooks {
  /** Config keys contributed by WX-CSS-PROP / WX-SKIN. */
  configContributed: string[];
  /** Selector strings from WX-CSS-SELECTOR. */
  cssSelectors: string[];
}

export interface DossierWrapperContext {
  name: string;
  level: ClassifierLevel | null;
}

export interface DossierFinding {
  rule: string;
  findingId: string;
  risk: number;
  confidence: string;
}

export interface EntityDossier {
  entityId: string;
  kind: DossierEntityKind;
  definingFile: { path: string; spanStart: number; spanEnd: number };
  identity: { viewType?: string; protoName?: string; wrapperName?: string };
  consumedApi: DossierConsumedApi[];
  events: DossierEvent[];
  dataLinks: DossierDataLink[];
  styleHooks: DossierStyleHooks;
  wrapper: DossierWrapperContext | null;
  findings: DossierFinding[];
  ledgerStatus: string | null;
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

// ─── buildDossier ─────────────────────────────────────────────────────────────

/**
 * Build a dossier for a single entity.
 *
 * @param db       SQLite database handle.
 * @param entityId Integer entity ID (from `entities` table).
 * @returns        EntityDossier or null if the entity does not exist.
 */
export function buildDossier(
  db: Database,
  entityId: number,
): EntityDossier | null {
  // Step 1: resolve entity row.
  const entityRow = db
    .prepare<[number], {
      id: number;
      kind: string;
      name: string;
      file_id: number;
      span_start: number;
      span_end: number;
    }>(
      `SELECT id, kind, name, file_id, span_start, span_end FROM entities WHERE id = ?`,
    )
    .get(entityId) as
    | {
        id: number;
        kind: string;
        name: string;
        file_id: number;
        span_start: number;
        span_end: number;
      }
    | undefined;

  if (!entityRow) return null;

  // Step 2: resolve file row.
  const fileRow = db
    .prepare<[number], { id: number; path: string }>(
      `SELECT id, path FROM files WHERE id = ?`,
    )
    .get(entityRow.file_id) as { id: number; path: string } | undefined;

  if (!fileRow) return null;

  const { id, kind, span_start, span_end } = entityRow;

  // Step 3: collect all findings for this file.
  const fileFindings = db
    .prepare<[number], {
      finding_id: string;
      rule: string;
      span_start: number;
      span_end: number;
      risk: number;
      confidence: string;
      data_json: string;
      snippet: string;
    }>(
      `SELECT finding_id, rule, span_start, span_end, risk, confidence, data_json, snippet
       FROM findings WHERE file_id = ?`,
    )
    .all(fileRow.id) as Array<{
      finding_id: string;
      rule: string;
      span_start: number;
      span_end: number;
      risk: number;
      confidence: string;
      data_json: string;
      snippet: string;
    }>;

  // Step 4: build identity from the most specific finding.
  const identity: EntityDossier['identity'] = {};

  for (const f of fileFindings) {
    const data = tryParseJson(f.data_json);

    if (f.rule === 'WX-VIEW' && data) {
      identity.viewType = (data as { viewType?: string }).viewType ?? undefined;
    } else if (f.rule === 'WX-PROTO' && data) {
      const protoData = data as unknown as WxProtoData | null;
      if (protoData && typeof protoData.name === 'string') {
        identity.protoName = protoData.name;
      }
    } else if (f.rule === 'WX-WRAPPER' && data) {
      const wrapperData = data as unknown as WxWrapperData | null;
      if (wrapperData && typeof wrapperData.componentName === 'string') {
        identity.wrapperName = wrapperData.componentName;
      }
    }
  }

  // Step 5: build consumedApi table (config keys used).
  // WX-CSS-PROP, WX-SKIN, WX-HTML-HELPER, WX-LOCALE, WX-MISC-GLOBAL → consumedApi.
  const consumedApi: DossierConsumedApi[] = [];
  const seenConsumedApi = new Set<string>();

  for (const f of fileFindings) {
    if (
      ['WX-CSS-PROP', 'WX-SKIN', 'WX-HTML-HELPER', 'WX-LOCALE', 'WX-MISC-GLOBAL'].includes(f.rule)
    ) {
      const key = `${f.rule}:${f.snippet}`;
      if (!seenConsumedApi.has(key)) {
        seenConsumedApi.add(key);
        consumedApi.push({
          fromRule: f.rule,
          snippet: f.snippet,
          spanStart: f.span_start,
          spanEnd: f.span_end,
        });
      }
    }
  }

  // Step 6: build events table from WX-EVENT findings.
  const events: DossierEvent[] = [];
  for (const f of fileFindings) {
    if (f.rule !== 'WX-EVENT') continue;
    const data = tryParseJson(f.data_json) as WxEventData | null;
    if (data && typeof data.eventName === 'string') {
      events.push({
        rule: 'WX-EVENT',
        name: data.eventName,
        spanStart: data.spanStart ?? 0,
        spanEnd: data.spanEnd ?? 0,
      });
    }
  }

  // Step 7: build dataLinks from WX-PROXY-DEF findings.
  // NOTE: entity_id is NULL for proxy findings; extract proxy name from data_json.
  const dataLinks: DossierDataLink[] = [];
  const proxyNames = new Set<string>();

  for (const f of fileFindings) {
    if (f.rule === 'WX-PROXY-DEF') {
      const data = tryParseJson(f.data_json) as WxProxyDefData | null;
      if (data && typeof data.name === 'string') {
        proxyNames.add(data.name);
      }
    }
  }

  for (const proxyName of proxyNames) {
    // Collect all WX-PROXY-DEF rows and filter by name in data_json.
    const allProxyDefRows = db
      .prepare<[], { data_json: string }>(
        `SELECT data_json FROM findings WHERE rule = 'WX-PROXY-DEF'`,
      )
      .all() as Array<{ data_json: string }>;

    const ops: string[] = [];
    for (const row of allProxyDefRows) {
      const d = tryParseJson(row.data_json) as WxProxyDefData | null;
      if (!d || d.name !== proxyName) continue;
      if (d.hasLoad) ops.push('load');
      if (d.hasSave) ops.push('save');
      if (d.hasResult) ops.push('result');
    }
    if (ops.length > 0) {
      dataLinks.push({ proxyName, endpoints: ops });
    }
  }

  // Step 8: build styleHooks from WX-CSS-PROP and WX-SKIN.
  const styleHooks: DossierStyleHooks = { configContributed: [], cssSelectors: [] };
  const seenStyle = new Set<string>();

  for (const f of fileFindings) {
    const data = tryParseJson(f.data_json);

    if (f.rule === 'WX-CSS-PROP') {
      const cssProp = data as WxCssPropData | null;
      if (cssProp?.skinName && !seenStyle.has(`css-prop:${cssProp.skinName}`)) {
        seenStyle.add(`css-prop:${cssProp.skinName}`);
        styleHooks.configContributed.push(cssProp.skinName);
      }
    } else if (f.rule === 'WX-SKIN') {
      const skin = data as WxSkinData | null;
      if (skin && typeof skin.skinName === 'string' && !seenStyle.has(`skin:${skin.skinName}`)) {
        seenStyle.add(`skin:${skin.skinName}`);
        styleHooks.configContributed.push(skin.skinName);
      }
    }
  }

  // Step 9: build findings summary.
  const findings: DossierFinding[] = fileFindings.map((f) => ({
    rule: f.rule,
    findingId: f.finding_id,
    risk: f.risk,
    confidence: f.confidence,
  }));

  // Step 10: ledgerStatus — query meta table.
  const ledgerRow = db
    .prepare<[], { value: string }>(
      `SELECT value FROM meta WHERE key = 'ledger_status'`,
    )
    .get() as { value: string } | undefined;
  const ledgerStatus: string | null = ledgerRow?.value ?? null;

  // Step 11: wrapper context (from wrappers classifier).
  let wrapper: DossierWrapperContext | null = null;
  if (kind === 'view' && identity.wrapperName) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      const { classifyOne } = require('./wrappers.js');
      const result = classifyOne(db, id);
      if (result) {
        wrapper = {
          name: identity.wrapperName,
          level: result.level,
        };
      }
    } catch {
      // wrappers.ts may not be available — leave null
    }
  }

  return {
    entityId: String(id),
    kind: kind as DossierEntityKind,
    definingFile: {
      path: fileRow.path,
      spanStart: span_start,
      spanEnd: span_end,
    },
    identity,
    consumedApi,
    events,
    dataLinks,
    styleHooks,
    wrapper,
    findings,
    ledgerStatus,
  };
}
