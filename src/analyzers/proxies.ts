/**
 * dewebix analyze proxies — proxy endpoint table builder
 * Per docs/m4-unblock/phase-3-full-rule-catalog.md §Proxy analyzer
 *
 * Reads WX-PROXY-DEF and WX-PROXY-URL findings from the SQLite index and
 * builds an endpoint table per proxy with verbatim transform bodies
 * (spec §6.4 contract).
 *
 * Public API (locked per plan):
 *   buildEndpointTable(db, proxyName): ProxyEndpointTable | null
 *   listEndpoints(db): ProxyEndpointTable[]
 */

import type Database from 'better-sqlite3';
import type { WxProxyDefData, WxProxyUrlData } from '../rules/finding-schemas.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export interface ProxyEndpoint {
  operation: 'load' | 'save' | 'result' | string;
  /** Bare URL (prefix stripped). For WX-PROXY-URL findings; empty string when absent. */
  url: string;
  /** HTTP method inferred from operation type. */
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | null;
  /**
   * Verbatim transform body captured from WX-PROXY-DEF.data_json.
   * Byte-exact source slice of the function expression body — never
   * re-parsed or reformatted (spec §6.4).
   */
  transformBody: string | null;
}

export interface ProxyEndpointTable {
  name: string;
  endpoints: ProxyEndpoint[];
  generatedAt: string; // ISO-8601
}

// ─── Internal helpers ────────────────────────────────────────────────────────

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
 * Infer HTTP method from proxy operation name.
 * Convention: load → GET, save → POST, result → (no HTTP method).
 */
function inferMethod(operation: string): 'GET' | 'POST' | 'PUT' | 'DELETE' | null {
  switch (operation) {
    case 'load':
      return 'GET';
    case 'save':
      return 'POST';
    case 'result':
      return null;
    default:
      return null;
  }
}

// ─── buildEndpointTable ───────────────────────────────────────────────────────

/**
 * Build an endpoint table for a single named proxy.
 *
 * @param db         SQLite database handle (from openStore).
 * @param proxyName  The proxy name (e.g. `cachedRest` from `webix.proxy.cachedRest = …`).
 * @returns          ProxyEndpointTable or null if no WX-PROXY-DEF finding exists
 *                   for this proxy name.
 */
export function buildEndpointTable(
  db: Database.Database,
  proxyName: string,
): ProxyEndpointTable | null {
  // Step 1: find WX-PROXY-DEF findings for this proxy name.
  // NOTE: entity_id is an INTEGER FK to entities(id); proxy names are stored as
  // null since they have no entity row. We identify by rule + data_json.name.
  const allProxyDefRows = db
    .prepare<[], { finding_id: string; data_json: string }>(
      `SELECT finding_id, data_json FROM findings WHERE rule = 'WX-PROXY-DEF'`,
    )
    .all() as Array<{ finding_id: string; data_json: string }>;

  const proxyDefRows = allProxyDefRows.filter((row) => {
    const data = tryParseJson(row.data_json) as WxProxyDefData | null;
    return data?.name === proxyName;
  });

  if (proxyDefRows.length === 0) return null;

  // Take the first matching finding (proxy names should be unique).
  const { data_json } = proxyDefRows[0];
  const data = tryParseJson(data_json) as WxProxyDefData | null;
  if (!data) return null;

  // Step 2: collect WX-PROXY-URL findings for the same proxy prefix.
  // entity_id is NULL for URL findings too; extract from data_json.prefix.
  const allProxyUrlRows = db
    .prepare<[], { data_json: string }>(
      `SELECT data_json FROM findings WHERE rule = 'WX-PROXY-URL'`,
    )
    .all() as Array<{ data_json: string }>;

  const proxyUrlRows = allProxyUrlRows.filter((row) => {
    const urlData = tryParseJson(row.data_json) as WxProxyUrlData | null;
    return urlData?.prefix === proxyName;
  });

  const urlByOperation = new Map<string, string>();
  for (const row of proxyUrlRows) {
    const urlData = tryParseJson(row.data_json) as WxProxyUrlData | null;
    if (!urlData) continue;
    // WX-PROXY-URL.context maps to the same operation names.
    const op = urlData.context === 'url' ? 'load' : urlData.context;
    if (!urlByOperation.has(op)) {
      urlByOperation.set(op, urlData.target);
    }
  }

  // Step 3: build endpoint list from WX-PROXY-DEF.hasLoad / hasSave / hasResult.
  const operations: Array<'load' | 'save' | 'result'> = [];
  if (data.hasLoad) operations.push('load');
  if (data.hasSave) operations.push('save');
  if (data.hasResult) operations.push('result');

  const endpoints: ProxyEndpoint[] = operations.map((op) => ({
    operation: op,
    url: urlByOperation.get(op) ?? '',
    method: inferMethod(op),
    transformBody: data.transformBody ?? null,
  }));

  return {
    name: proxyName,
    endpoints,
    generatedAt: new Date().toISOString(),
  };
}

// ─── listEndpoints ────────────────────────────────────────────────────────────

/**
 * List endpoint tables for all proxies in the index.
 *
 * @param db SQLite database handle.
 * @returns  Array of ProxyEndpointTable, one per distinct proxy name.
 *           Sorted alphabetically by proxy name (deterministic).
 */
export function listEndpoints(db: Database.Database): ProxyEndpointTable[] {
  // Collect distinct proxy names from WX-PROXY-DEF findings.
  // NOTE: entity_id is NULL for proxy findings (no entity row); extract from data_json.
  const allProxyDefRows = db
    .prepare<[], { finding_id: string; data_json: string }>(
      `SELECT finding_id, data_json FROM findings WHERE rule = 'WX-PROXY-DEF'`,
    )
    .all() as Array<{ finding_id: string; data_json: string }>;

  const seenNames = new Set<string>();
  for (const row of allProxyDefRows) {
    const data = tryParseJson(row.data_json) as WxProxyDefData | null;
    if (data?.name) seenNames.add(data.name);
  }

  const tables: ProxyEndpointTable[] = [];

  for (const proxyName of seenNames) {
    const table = buildEndpointTable(db, proxyName);
    if (table) tables.push(table);
  }

  // Sort by name for deterministic output.
  tables.sort((a, b) => a.name.localeCompare(b.name));

  return tables;
}
