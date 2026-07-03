/**
 * Repo probing: detect Webix entry style, globals, and wrapper hints
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';

export interface ProbeResult {
  entryStyle: 'module' | 'global' | 'unknown';
  webixGlobals: string[];
  wrapperHints: string[];
  knownReactWrapperNames: string[];
  warnings: string[];
}

const WRAPPER_PATTERN = /Wrapper/i;
const MODULE_IMPORT_RE = /\bimport\s+.*\bfrom\s+['"]webix['"]/;
const REQUIRE_RE = /\brequire\s*\(\s*['"]webix['"]\s*\)/;
const GLOBAL_RE = /\bwindow\.webix\b/;
const DOLLAR_GLOBAL_RE = /\$\$\s*\(\s*['"][^'"]+['"]\s*\)/;

export function probeRepo(cwd: string): ProbeResult {
  const result: ProbeResult = {
    entryStyle: 'unknown',
    webixGlobals: [],
    wrapperHints: [],
    knownReactWrapperNames: [],
    warnings: [],
  };

  // Always include defaults
  result.webixGlobals = ['webix', '$$'];

  // Read package.json to check webix dependency
  const pkgPath = join(cwd, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
      if (pkg.dependencies?.webix || pkg.peerDependencies?.webix) {
        if (!result.webixGlobals.includes('webix')) {
          result.webixGlobals.push('webix');
        }
      }
    } catch {
      result.warnings.push('Could not parse package.json');
    }
  }

  // Scan JS/TS/JSX/TSX files
  const files = collectSourceFiles(cwd, cwd);

  for (const file of files) {
    try {
      const content = readFileSync(file, 'utf-8');
      const relativePath = file.replace(cwd + '/', '').replace(cwd + '\\', '');

      // Check for module imports
      if (MODULE_IMPORT_RE.test(content)) {
        result.entryStyle = 'module';
      }

      // Check for require
      if (REQUIRE_RE.test(content)) {
        if (result.entryStyle === 'unknown') {
          result.entryStyle = 'module'; // require is still module-style
        }
      }

      // Check for global webix
      if (GLOBAL_RE.test(content)) {
        if (result.entryStyle === 'unknown') {
          result.entryStyle = 'global';
        }
      }

      // Check for $$ global usage
      if (DOLLAR_GLOBAL_RE.test(content)) {
        if (!result.webixGlobals.includes('$$')) {
          result.webixGlobals.push('$$');
        }
      }

      // Check for wrapper file names
      const filename = basename(file);
      if (WRAPPER_PATTERN.test(filename)) {
        result.wrapperHints.push(file);
        // Check if it's a React file
        if (/\.(jsx|tsx)$/.test(file)) {
          // Check if it uses React hooks or React imports
          if (/\bimport\s+.*\bfrom\s+['"]react['"]/.test(content)) {
            result.knownReactWrapperNames.push(relativePath);
          }
        }
      }
    } catch {
      result.warnings.push(`Could not read file: ${file}`);
    }
  }

  // Deduplicate
  result.webixGlobals = [...new Set(result.webixGlobals)];
  result.wrapperHints = [...new Set(result.wrapperHints)];
  result.knownReactWrapperNames = [...new Set(result.knownReactWrapperNames)];

  return result;
}

function collectSourceFiles(dir: string, cwd: string, collected: string[] = []): string[] {
  const SKIP_DIRS = new Set([
    'node_modules',
    '.git',
    'dist',
    'coverage',
    '.dewebix',
    '.next',
    '.nuxt',
    'vendor',
  ]);

  let entries: import('node:fs').Dirent[] = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return collected;
  }

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);

    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.')) {
        collectSourceFiles(fullPath, cwd, collected);
      }
    } else if (entry.isFile()) {
      if (/\.(js|jsx|ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
        collected.push(fullPath);
      }
    }
  }

  return collected;
}
