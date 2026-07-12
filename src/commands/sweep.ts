/**
 * dewebix sweep command — sync walk → parse → rule visitors → DB write
 * Per m5-stretch.md §5 Task M5.0
 *
 * Full pipeline:
 *  1. loadConfig(cwd)
 *  2. openStore(.dewebix/index.db)
 *  3. scanWithCacheSync — walk + cache-aware parse
 *  4. For each parsed file, run rule visitors
 *  5. Upsert findings to the index DB
 *
 * Findings are written idempotently (INSERT OR REPLACE on finding_id),
 * so re-running sweep on the same corpus is safe.
 */

import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { loadConfig } from '../config/loader.js';
import { openStore } from '../index/store.js';
import type { Database } from '../index/sqlite-adapter.js';
import { scanWithCacheSync, type FileDisposition } from '../scanners/cache-aware.js';
import { runRulesOnFile } from '../rules/run.js';
import type { Finding } from '../rules/types.js';
import type { Confidence } from '../index/types.js';
import type { EntityKind } from '../index/types.js';

export interface SweepOptions {
  cwd: string;
  incremental?: boolean;
  verbose?: boolean;
}

export interface SweepSummary {
  filesScanned: number;
  filesCached: number;
  filesParsed: number;
  filesFailed: number;
  findingsWritten: number;
  totalMs: number;
}

function findingToInsert(finding: Finding, fileId: number, entityId: number | null): {
  findingId: string;
  rule: string;
  fileId: number;
  spanStart: number;
  spanEnd: number;
  entityId: number | null;
  risk: number;
  confidence: Confidence;
  dataJson: string;
  snippet: string;
} {
  return {
    findingId: finding.findingId,
    rule: finding.rule,
    fileId,
    spanStart: finding.spanStart,
    spanEnd: finding.spanEnd,
    entityId,
    risk: finding.risk,
    confidence: finding.confidence,
    dataJson: JSON.stringify(finding.data ?? {}),
    snippet: finding.snippet,
  };
}

/**
 * Run a full sweep of the repository: walk → parse → rule visitors → DB write.
 *
 * Returns a summary of what was done.
 */
export function runSweep(opts: SweepOptions): SweepSummary {
  const { cwd, verbose = false } = opts;
  const start = performance.now();

  const config = loadConfig({ cwd });
  const dbPath = join(cwd, '.dewebix', 'index.db');
  const db = openStore(dbPath);

  if (verbose) {
    console.error(`[sweep] Config loaded for: ${cwd}`);
    console.error(`[sweep] Index DB: ${dbPath}`);
  }

  // 1. Cache-aware scan.
  const scanResult = scanWithCacheSync({
    repoRoot: cwd,
    config,
    cachePath: join(cwd, '.dewebix', 'hash-cache.json'),
  });

  if (verbose) {
    console.error(`[sweep] Scanned ${scanResult.summary.totalFiles} files`);
    console.error(`[sweep]   cached:   ${scanResult.summary.cached}`);
    console.error(`[sweep]   parsed:   ${scanResult.summary.parsed}`);
    console.error(`[sweep]   css:      ${scanResult.summary.cssScanned}`);
    console.error(`[sweep]   failed:   ${scanResult.summary.parseFailed}`);
  }

  let filesScanned = 0;
  let filesCached = 0;
  let filesParsed = 0;
  let filesFailed = 0;
  let findingsWritten = 0;

  // 2. For each disposition, upsert file + run rule visitors + write findings.
  for (const disp of scanResult.files) {
    if (disp.status === 'unsupported' || disp.status === 'legacy') {
      continue;
    }

    filesScanned++;

    // Always upsert the file FIRST — required before any finding insertion.
    let fileId = 0;
    try {
      fileId = upsertFile(db, disp);
    } catch (err) {
      if (verbose) {
        console.error(`[sweep] upsertFile failed for ${disp.file.relative}: ${(err as Error).message}`);
      }
      continue;
    }
    if (fileId === 0) {
      if (verbose) {
        console.error(`[sweep] WARNING: upsertFile returned 0 for ${disp.file.relative}`);
      }
      continue;
    }



    if (disp.status === 'cached') {
      filesCached++;
      // On cache hit for parseable files, skip visitor run.
      if (disp.parseResult) {
        // Has a parse result — nothing to write (already up to date).
        continue;
      }
      // On cache hit for CSS files with cached findings, upsert them.
      if (disp.cssFindings && disp.cssFindings.length > 0) {
        for (const cssFinding of disp.cssFindings) {
          const insert = {
            findingId: cssFinding.rule + ':' + disp.file.relative + ':cached',
            rule: cssFinding.rule,
            fileId,
            spanStart: 0,
            spanEnd: 0,
            entityId: null,
            risk: 0,
            confidence: cssFinding.confidence as Confidence,
            dataJson: '{}',
            snippet: cssFinding.snippet,
          };
          upsertFinding(db, insert);
          findingsWritten++;
        }
      }
      continue;
    }

    // Only run visitors on files with parse results.
    if (disp.status !== 'parsed' && disp.status !== 'css') {
      filesFailed++;
      continue;
    }

    // Run rule visitors.
    // For parsed JS/TS files, read source from disk.
    const source = disp.status === 'css'
      ? ''
      : (readFileSync(disp.file.absolute, 'utf-8') as string);
    const webixGlobals = config.webixGlobals ?? ['webix', '$$'];

    let findings: Finding[] = [];
    if (disp.status === 'css') {
      // CSS file — pass cached findings through.
      findings = runRulesOnFile(disp, undefined, disp.cssFindings, webixGlobals);
    } else {
      findings = runRulesOnFile(disp, source, undefined, webixGlobals);
    }

    // Materialize named migration units before linking their findings.
    for (const f of findings) {
      const entityId = upsertEntityForFinding(db, f, fileId);
      const insert = findingToInsert(f, fileId, entityId);
      upsertFinding(db, insert);
      findingsWritten++;
    }

    if (disp.status === 'parsed') {
      filesParsed++;
    }
  }

  db.close();

  const totalMs = performance.now() - start;
  return {
    filesScanned,
    filesCached,
    filesParsed,
    filesFailed,
    findingsWritten,
    totalMs,
  };
}

function entityKindForFinding(finding: Finding): EntityKind | null {
  switch (finding.rule) {
    case 'WX-VIEW': return 'view';
    case 'WX-ID-DEF': return 'widget_id';
    case 'WX-COLLECTION': return 'collection';
    case 'WX-EVENT-HANDLER': return 'event_handler';
    case 'WX-JET': return 'jet_view';
    default: return null;
  }
}

/** Upsert a named migration unit and return its database id for finding linkage. */
function upsertEntityForFinding(db: Database, finding: Finding, fileId: number): number | null {
  const kind = entityKindForFinding(finding);
  if (!kind || !finding.entityId) return null;

  const existing = db.prepare<[number, string, string], { id: number }>(`
    SELECT id FROM entities WHERE file_id = ? AND kind = ? AND name = ?
  `).get(fileId, kind, finding.entityId) as { id: number } | undefined;
  if (existing) return existing.id;

  const result = db.prepare<[string, string, number, number, number, string], { lastInsertRowid: number }>(`
    INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    kind,
    finding.entityId,
    fileId,
    finding.spanStart,
    finding.spanEnd,
    JSON.stringify(finding.data ?? {}),
  );
  return Number(result.lastInsertRowid);
}

/** Upsert a file record; returns the file ID. */
function upsertFile(
  db: Database,
  disp: FileDisposition,
): number {
  const lang = disp.status === 'css' ? 'css' : 'js';
  const loc = 0; // LOC is optional; skipping for now (Phase 5 M5.0).
  const scannedAt = new Date().toISOString();

  // Use INSERT ... ON CONFLICT DO UPDATE to avoid triggering FK cascade
  // (INSERT OR REPLACE would DELETE the existing row, triggering cascade
  // deletion of related findings — which is wrong for incremental updates).
  db.prepare(
    `INSERT INTO files (path, hash, lang, loc, scanned_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       hash = excluded.hash,
       lang = excluded.lang,
       loc  = excluded.loc,
       scanned_at = excluded.scanned_at`,
  ).run(disp.file.relative, disp.hash ?? '', lang, loc, scannedAt);

  // Retrieve the ID.
  const row = db
    .prepare<[string], { id: number }>(
      'SELECT id FROM files WHERE path = ?',
    )
    .get(disp.file.relative) as { id: number } | undefined;

  return row?.id ?? 0;
}

/** Upsert a finding (INSERT OR REPLACE). */
function upsertFinding(
  db: Database,
  insert: {
    findingId: string;
    rule: string;
    fileId: number;
    spanStart: number;
    spanEnd: number;
    entityId: number | null;
    risk: number;
    confidence: Confidence;
    dataJson: string;
    snippet: string;
  },
): void {
  db.prepare(
    `INSERT OR REPLACE INTO findings
       (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    insert.findingId,
    insert.rule,
    insert.fileId,
    insert.spanStart,
    insert.spanEnd,
    insert.entityId,
    insert.risk,
    insert.confidence,
    insert.dataJson,
    insert.snippet,
  );
}
