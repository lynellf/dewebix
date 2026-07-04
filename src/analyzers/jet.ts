/**
 * dewebix analyze jet — deep-dive for webix-jet JetView subclasses and routes
 * Per m5-stretch.md §5 Task M5.2
 *
 * Enumerates:
 * - JetView subclasses
 * - Route definitions
 * - App wiring patterns
 *
 * Index-aware: when a database handle is provided and the index has
 * `entities WHERE kind='jet_view'`, builds the result from those rows
 * and their WX-JET findings. Falls back to regex scanning otherwise.
 */

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

export interface JetViewInfo {
  file: string;
  className: string;
  extendsClass: string;
  line: number;
}

export interface JetRoute {
  file: string;
  path: string;
  view?: string;
  line: number;
}

export interface JetAnalysis {
  views: JetViewInfo[];
  routes: JetRoute[];
  analysisRoot: string;
  generatedAt: string;
  /** Whether this result came from the index or regex scanning. */
  source: 'index' | 'regex';
}

/** Match JetView class declarations */
const JETVIEW_PATTERN = /class\s+(\w+)\s+extends\s+(?:webix\.jet\.)?JetView\b/g;
/** Match app.jet() or url() route patterns */
const ROUTE_PATTERN = /this\.jet\(\s*['"]([^'"]+)['"]|url\(\s*['"]([^'"]+)['"]|addSubRoute\(\s*['"]([^'"]+)['"]/g;
/** Match app.config.routes or URL configuration */
const CONFIG_ROUTE_PATTERN = /(?:routes|Urls?)\s*:\s*\[([^\]]+)\]/g;

function* walkDir(dir: string): Generator<string> {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
    const full = join(dir, entry);
    try {
      const stat = statSync(full);
      if (stat.isDirectory()) {
        yield* walkDir(full);
      } else if (stat.isFile() && /\.(js|ts|jsx|tsx)$/.test(entry)) {
        yield full;
      }
    } catch {
      continue;
    }
  }
}

/** Build JetAnalysis from the index DB. Returns null if no jet_view entities exist. */
function analyzeJetFromIndex(
  db: Database.Database,
  rootDir: string,
): JetAnalysis | null {
  const rows = db
    .prepare<[], {
      name: string;
      file_id: number;
      data_json: string;
      file_path: string;
    }>(
      `SELECT e.name, e.file_id, e.data_json, f.path AS file_path
       FROM entities e
       JOIN files f ON e.file_id = f.id
       WHERE e.kind = 'jet_view'`,
    )
    .all() as Array<{
      name: string;
      file_id: number;
      data_json: string;
      file_path: string;
    }>;

  if (rows.length === 0) return null;

  const views: JetViewInfo[] = rows.map((row) => {
    const data = tryParseJson(row.data_json);
    return {
      file: row.file_path,
      className: (data?.['className'] as string | undefined) ?? row.name,
      extendsClass: (data?.['extendsClass'] as string | undefined) ?? 'JetView',
      line: 0,
    };
  });

  // Routes from WX-JET findings.
  const routeRows = db
    .prepare<[string], {
      file_id: number;
      data_json: string;
      file_path: string;
    }>(
      `SELECT ft.file_id, ft.data_json, f.path AS file_path
       FROM findings ft
       JOIN files f ON ft.file_id = f.id
       WHERE ft.rule = 'WX-JET'`,
    )
    .all('WX-JET') as Array<{
      file_id: number;
      data_json: string;
      file_path: string;
    }>;

  const routes: JetRoute[] = routeRows.map((row) => {
    const data = tryParseJson(row.data_json);
    return {
      file: row.file_path,
      path: (data?.['path'] as string | undefined) ?? '',
      view: data?.['view'] as string | undefined,
      line: 0,
    };
  });

  return {
    views,
    routes,
    analysisRoot: rootDir,
    generatedAt: new Date().toISOString(),
    source: 'index',
  };
}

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
 * Analyze JetView subclasses and routes.
 *
 * When `db` is provided and the index has `entities WHERE kind='jet_view'`,
 * builds the result from the index. Falls back to regex scanning otherwise.
 */
export function analyzeJet(rootDir: string, db?: Database.Database): JetAnalysis {
  // Try index-aware path first.
  if (db) {
    try {
      const result = analyzeJetFromIndex(db, rootDir);
      if (result) return result;
    } catch {
      // Fall through to regex
    }
  }

  // Regex fallback (original implementation).
  const views: JetViewInfo[] = [];
  const routes: JetRoute[] = [];

  for (const file of walkDir(rootDir)) {
    let content: string;
    try {
      content = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }

    // Find JetView subclasses
    let m: RegExpExecArray | null;
    JETVIEW_PATTERN.lastIndex = 0;
    while ((m = JETVIEW_PATTERN.exec(content)) !== null) {
      views.push({
        file,
        className: m[1],
        extendsClass: m[2],
        line: content.slice(0, m.index).split('\n').length,
      });
    }

    // Find routes
    ROUTE_PATTERN.lastIndex = 0;
    while ((m = ROUTE_PATTERN.exec(content)) !== null) {
      const path = m[1] ?? m[2] ?? m[3];
      if (path) {
        routes.push({
          file,
          path,
          line: content.slice(0, m.index).split('\n').length,
        });
      }
    }

    // Find config routes
    CONFIG_ROUTE_PATTERN.lastIndex = 0;
    while ((m = CONFIG_ROUTE_PATTERN.exec(content)) !== null) {
      const block = m[1];
      const subMatches = [...block.matchAll(/['"]([^'"]+)['"]\s*:\s*(\w+)/g)];
      for (const sub of subMatches) {
        routes.push({
          file,
          path: sub[1],
          view: sub[2],
          line: content.slice(0, m.index).split('\n').length,
        });
      }
    }
  }

  return {
    views,
    routes,
    analysisRoot: rootDir,
    generatedAt: new Date().toISOString(),
    source: 'regex',
  };
}

export function formatJetAnalysis(result: JetAnalysis): string {
  const lines: string[] = [];
  lines.push('# Jet Analysis Results\n');
  lines.push(`**Root:** ${result.analysisRoot}`);
  lines.push(`**Scanned:** ${result.generatedAt}`);
  lines.push(`**Source:** ${result.source}\n`);
  lines.push(`## JetView Subclasses (${result.views.length})\n`);
  if (result.views.length === 0) {
    lines.push('_No JetView subclasses found._\n');
  } else {
    for (const view of result.views) {
      lines.push(`- \`${view.className}\` extends \`${view.extendsClass}\` — \`${view.file}:${view.line}\``);
    }
    lines.push('');
  }
  lines.push(`## Routes (${result.routes.length})\n`);
  if (result.routes.length === 0) {
    lines.push('_No routes found._\n');
  } else {
    for (const route of result.routes) {
      const view = route.view ? ` → ${route.view}` : '';
      lines.push(`- \`${route.path}\`${view} — \`${route.file}:${route.line}\``);
    }
    lines.push('');
  }
  lines.push('## Migration Notes\n');
  lines.push('- Replace `JetView` with React class/function components');
  lines.push('- Replace `JetRoute` with React Router `<Route>` definitions');
  lines.push('- Replace `this.jet()` navigation with React Router `useNavigate` hook');
  return lines.join('\n');
}
