/**
 * dewebix analyze jet — deep-dive for webix-jet JetView subclasses and routes
 * Per m5-stretch.md §5 Task M5.2
 *
 * Enumerates:
 * - JetView subclasses
 * - Route definitions
 * - App wiring patterns
 */

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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

export function analyzeJet(rootDir: string): JetAnalysis {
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
  };
}

export function formatJetAnalysis(result: JetAnalysis): string {
  const lines: string[] = [];
  lines.push('# Jet Analysis Results\n');
  lines.push(`**Root:** ${result.analysisRoot}`);
  lines.push(`**Scanned:** ${result.generatedAt}\n`);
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
