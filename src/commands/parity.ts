/**
 * dewebix parity --emit-stubs — generate Playwright spec skeletons
 * Per m5-stretch.md §5 Task M5.3
 *
 * Reads config-level `id:` and `label:` values from the index.
 * When an index DB exists at `.dewebix/index.db`, reads entities table
 * for `kind IN ('view','widget_id')`.
 * Otherwise falls back to regex-based scanning.
 * Emits Playwright spec stubs with test.skip() calls.
 * Does NOT run tests.
 */

import { readFileSync, statSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { Command } from 'commander';
import { openStore, initStore } from '../index/store.js';
import type { Database } from '../index/sqlite-adapter.js';

export interface ParityStub {
  testName: string;
  id?: string;
  label?: string;
  file: string;
  line: number;
}

export interface ParityOptions {
  rootDir?: string;
  outDir?: string;
  format?: 'playwright' | 'jest';
  db?: Database;
}

const ID_PATTERN = /\bid\s*:\s*['"]([^'"]+)['"]/g;
const LABEL_PATTERN = /\blabel\s*:\s*['"]([^'"]+)['"]/g;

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
      } else if (stat.isFile() && /\.(js|jsx|ts|tsx)$/.test(entry)) {
        yield full;
      }
    } catch {
      continue;
    }
  }
}

/**
 * Collect stubs from the index DB (index-aware path).
 * Returns stubs for entities of kind 'view' or 'widget_id'.
 */
function collectStubsFromIndex(db: Database): ParityStub[] {
  const stubs: ParityStub[] = [];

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
       WHERE e.kind IN ('view', 'widget_id')`,
    )
    .all() as Array<{
      name: string;
      file_id: number;
      data_json: string;
      file_path: string;
    }>;

  for (const row of rows) {
    const data = tryParseJson(row.data_json);
    const id = (data?.['id'] as string | undefined) ?? row.name;
    const label = data?.['label'] as string | undefined;

    stubs.push({
      testName: `widget-${id}`,
      id,
      label,
      file: row.file_path,
      line: 0,
    });
  }

  return stubs;
}

function tryParseJson(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw);
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

/**
 * Collect stubs by regex scanning (fallback when no index exists).
 */
function collectStubsFromScan(rootDir: string): ParityStub[] {
  const stubs: ParityStub[] = [];

  for (const file of walkDir(rootDir)) {
    let content: string;
    try {
      content = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }

    let m: RegExpExecArray | null;
    ID_PATTERN.lastIndex = 0;
    while ((m = ID_PATTERN.exec(content)) !== null) {
      const id = m[1];
      const line = content.slice(0, m.index).split('\n').length;
      stubs.push({ testName: `widget-${id}`, id, file, line });
    }

    LABEL_PATTERN.lastIndex = 0;
    while ((m = LABEL_PATTERN.exec(content)) !== null) {
      const label = m[1];
      const line = content.slice(0, m.index).split('\n').length;
      stubs.push({ testName: `label-${label}`, label, file, line });
    }
  }

  // Deduplicate by test name
  const seen = new Set<string>();
  return stubs.filter((s) => {
    if (seen.has(s.testName)) return false;
    seen.add(s.testName);
    return true;
  });
}

/**
 * Collect parity stubs.
 * Index-aware when db is provided; falls back to regex scanning otherwise.
 */
export function collectStubs(rootDir: string, db?: Database): ParityStub[] {
  if (db) {
    try {
      return collectStubsFromIndex(db);
    } catch {
      // Fall through to regex scan
    }
  }
  return collectStubsFromScan(rootDir);
}

export function emitPlaywrightStubs(stubs: ParityStub[], outDir: string): string[] {
  const files: string[] = [];

  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }

  // Group stubs by file for organization
  const byFile = new Map<string, ParityStub[]>();
  for (const stub of stubs) {
    const dir = dirname(stub.file);
    const base = basename(stub.file, /\.(js|jsx|ts|tsx)$/.test(stub.file) ? stub.file.slice(stub.file.lastIndexOf('.')) : '');
    const key = `${dir}/${base}`;
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key)!.push(stub);
  }

  for (const [key, fileStubs] of byFile) {
    const specName = key.replace(/[^a-zA-Z0-9_-]/g, '_') + '.spec.ts';
    const specPath = join(outDir, specName);
    const content = generatePlaywrightSpec(fileStubs, key);
    writeFileSync(specPath, content, 'utf-8');
    files.push(specPath);
  }

  return files;
}

function generatePlaywrightSpec(stubs: ParityStub[], sourcePath: string): string {
  const tests = stubs
    .map((s) => {
      const idAttr = s.id ? `data-testid="${s.id}"` : '';
      return `test.skip('${escape(s.testName)}', async ({ page }) => {
  // Source: ${s.file}:${s.line}
  // TODO: Implement assertion
  // selector: [${idAttr}]${s.label ? `, label: "${escape(s.label ?? '')}"` : ''}
  await page.locator('[${idAttr}]').waitFor({ state: 'attached', timeout: 0 });
});`;
    })
    .join('\n\n');

  return `/**
 * @generated by dewebix 0.1.0 — parity stub
 * Source: ${sourcePath}
 *
 * NOTE: Tests are SKIPPED by default. Remove test.skip() after review.
 * This file does NOT execute automatically.
 */

import { test, expect } from '@playwright/test';

${tests}
`;
}

function escape(s: string): string {
  return s.replace(/'/g, "\\'");
}

export function buildParityCommand(_program: Command): Command {
  const parityCmd = new Command('parity');
  parityCmd
    .description('[experimental] Generate Playwright parity test stubs from detected ids/labels')
    .option('--emit-stubs', 'Emit Playwright spec stubs (does NOT run tests)')
    .option('--out <dir>', 'Output directory for stubs', 'tests/parity')
    .option('--root <dir>', 'Root directory to scan', 'src')
    .option('--format <fmt>', 'Test format: playwright (default) or jest', 'playwright')
    .action(async (opts: Record<string, unknown>) => {
      try {
        await initStore();
        const outDir = (opts.out as string) ?? 'tests/parity';
        const rootDir = (opts.root as string) ?? 'src';
        const cwd = (opts['cwd'] as string | undefined) ?? process.cwd();

        if (!opts.emitStubs) {
          console.log(
            JSON.stringify({
              error: {
                code: 'E_USAGE',
                message: 'Use --emit-stubs to generate stubs',
                hint: 'dewebix parity --emit-stubs',
              },
            }),
          );
          process.exit(2);
        }

        // Try to open index DB (index-aware path).
        let db: Database | undefined;
        let indexMode = false;
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (existsSync(dbPath)) {
          try {
            db = openStore(dbPath);
            indexMode = true;
          } catch {
            // Fall back to regex scan
          }
        }

        const stubs = collectStubs(rootDir, db);
        const files = emitPlaywrightStubs(stubs, outDir);

        if (db) db.close();

        console.log(
          JSON.stringify({
            action: 'stubs-emitted',
            count: stubs.length,
            files,
            outDir,
            mode: indexMode ? 'index-aware' : 'regex-fallback',
            note: 'Tests are skipped by default — remove test.skip() after review',
            generatedAt: new Date().toISOString(),
          }, null, 2),
        );

        process.exit(0);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  return parityCmd;
}
