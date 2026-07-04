/**
 * Cache-aware orchestration — ties the walker, parser, CSS scanner, legacy
 * scanner, and worker pool together with the Phase 3 hash-cache.
 *
 * Phase 4 end state: walking a repo classifies every file as
 * `parseable-ast | parseable-css | non-parseable`, applies the hash-cache,
 * and skips unchanged files. Rule visitors run in Phase 5.
 *
 * Phase 5 carry-forward (R19 fix):
 * CSS findings are stored in the hash cache alongside file hashes so that
 * WX-CSS-SELECTOR rule visitors can retrieve them on cache hits without
 * re-scanning the file. The hash cache format is extended with a top-level
 * `cssFindings` map (v2 format). On a cache hit for a CSS file, the
 * disposition's `cssFindings` field is populated from the cache.
 *
 * Key design decisions (from plan):
 * - Hash-cache is read once at start; written once at end (atomically).
 * - A failed walk leaves the on-disk cache unchanged.
 * - Deleted files are pruned from the cache.
 * - Legacy files (parse-error, binary, oversize) are never cached.
 * - `walkSync` is used in Phase 4; async `walk` is a Phase 6 stub.
 *
 * See: `.okf/workflows/phase5-css-cache-findings.md`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { readHashCache, readCssFindingsCache, writeCssFindingsCache, type CssFindingEntry } from '../index/hash-cache.js';
import type { RepoPath } from '../util/paths.js';
import { parseSource } from './parser.js';
import type { ParseResult } from './parser.js';
import type { DewebixConfig } from '../config/schema.js';
import { walkSync } from './walk.js';
import { scanCss, type CssFinding } from './css-scanner.js';
import {
  looksBinary,
  type LegacySkipReason,
} from './legacy-scanner.js';

// Re-export types for consumers.
export type { CssFinding };
export type { ParseResult };

/** Classification of a single file after scanning. */
export interface FileDisposition {
  file: RepoPath;
  /**
   * - 'cached': hash unchanged, parser not re-invoked
   * - 'parsed': parser succeeded
   * - 'parse-failed': parser returned ok:false
   * - 'css': CSS file; css-scanner ran
   * - 'legacy': classified as legacy (binary/oversize/parse-error)
   * - 'unsupported': extension not handled by any scanner
   */
  status: 'cached' | 'parsed' | 'parse-failed' | 'css' | 'legacy' | 'unsupported';
  /** sha256 of file content (always computed, even for cached files). */
  hash?: string;
  /** Parser output (only when status is 'parsed' or 'parse-failed'). */
  parseResult?: ParseResult;
  /** CSS findings (only when status is 'css'). */
  cssFindings?: CssFinding[];
  /** Legacy detail (only when status is 'legacy'). */
  legacyReason?: string;
  /** Wall-clock ms for this file's work. */
  durationMs: number;
}

/** Options for the cache-aware scanner. */
export interface CacheAwareOptions {
  /** Absolute path to the repo root. */
  repoRoot: string;
  /** Subset of DewebixConfig needed for scanning. */
  config: Pick<DewebixConfig, 'roots' | 'include' | 'exclude'>;
  /** Path to the on-disk hash cache. Default: `.dewebix/hash-cache.json`. */
  cachePath?: string;
  /** Pool size override. Default: 4. */
  poolSize?: number;
  /** For testing: provide a pre-built walker. */
  walkFn?: typeof walkSync;
}

/** Paths that are always excluded from scanning. */
const ALWAYS_EXCLUDED = ['**/.dewebix/**', '**/node_modules/**'];

/** Summary statistics for a cache-aware scan. */
export interface CacheAwareSummary {
  totalMs: number;
  totalFiles: number;
  cached: number;
  parsed: number;
  parseFailed: number;
  cssScanned: number;
  legacyRecorded: number;
  unsupported: number;
  /** True if hash-cache was written to disk at end. */
  cacheWritten: boolean;
}

/** Result of a cache-aware scan. */
export interface CacheAwareResult {
  files: FileDisposition[];
  summary: CacheAwareSummary;
}

/**
 * Synchronous cache-aware scan (the primary implementation for Phase 4).
 * Async `scanWithCache` wraps this via `Promise.resolve` — real async I/O
 * lands in Phase 6.
 */
export function scanWithCacheSync(opts: CacheAwareOptions): CacheAwareResult {
  const start = performance.now();
  const {
    repoRoot,
    config,
    cachePath = path.join(repoRoot, '.dewebix', 'hash-cache.json'),
    walkFn = walkSync,
  } = opts;

  // 1. Read existing hash cache and CSS findings cache (if any).
  const oldCache = readHashCache(cachePath);
  const oldCssFindings = readCssFindingsCache(cachePath);

  // 2. Walk the tree.
  const walkConfig = {
    ...config,
    exclude: [...ALWAYS_EXCLUDED, ...config.exclude],
  };
  const walkResult = walkFn({ repoRoot, config: walkConfig });

  const dispositions: FileDisposition[] = [];
  const newHashes = new Map<string, string>();
  const newCssFindings = new Map<string, CssFindingEntry[]>();
  let totalMs = 0;

  for (const file of walkResult.files) {
    const ext = path.extname(file.absolute).toLowerCase();
    const fileStart = performance.now();

    if (isUnsupportedExt(ext)) {
      dispositions.push({
        file,
        status: 'unsupported',
        durationMs: 0,
      });
      continue;
    }

    if (isCssExt(ext)) {
      // CSS file — scan with css-scanner (or retrieve from cache on hit).
      const cssResult = scanCssFile(file, oldCache, oldCssFindings, newHashes, newCssFindings);
      dispositions.push(cssResult);
    } else if (isParseableExt(ext)) {
      // Parseable JS/TS/JSX/TSX file.
      const disp = scanParseableFileSync(file, oldCache, newHashes);
      dispositions.push(disp);
    } else {
      // Legacy (min.js, etc.) — never cache.
      dispositions.push({
        file,
        status: 'legacy',
        legacyReason: classifyLegacy(file.absolute),
        durationMs: 0,
      });
    }

    totalMs += performance.now() - fileStart;
  }

  // 3. Write the updated hash cache (atomically at end; never on error).
  // Strategy: start from old cache, drop files not seen this walk, add/replace
  // with fresh hashes for files that were re-hashed (parsed or CSS scanned).
  // Cached files (unchanged hash) are preserved from the old cache.
  const walkedRelSet = new Set(walkResult.files.map((f) => f.relative));
  const finalCache = new Map<string, string>();

  // Copy old cache entries, dropping files that were not walked this run.
  for (const [relPath, hash] of oldCache) {
    if (!walkedRelSet.has(relPath)) continue; // Prune deleted/moved files.
    // Preserve the entry; will be overwritten if newHashes has it.
    finalCache.set(relPath, hash);
  }

  // Add fresh hashes from this walk (overwrites any preserved entry above).
  for (const [relPath, hash] of newHashes) {
    finalCache.set(relPath, hash);
  }

  let cacheWritten = false;
  if (finalCache.size > 0) {
    // Write directly without preserving old entries (scanner use case).
    // readHashCache / writeHashCache preserve forward-compat keys, but for
    // the scanner we want an exact snapshot of what was walked.
    const dir = path.dirname(cachePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      cachePath,
      JSON.stringify({ v: 2, hashes: Object.fromEntries(finalCache) }, null, 2) + '\n',
      'utf-8',
    );
    cacheWritten = true;
  }

  // Write CSS findings cache (Phase 5 carry-forward: R19 fix).
  if (newCssFindings.size > 0) {
    writeCssFindingsCache(newCssFindings, cachePath);
    cacheWritten = true;
  }

  // 4. Build summary.
  const summary: CacheAwareSummary = {
    totalMs: performance.now() - start,
    totalFiles: dispositions.length,
    cached: dispositions.filter((d) => d.status === 'cached').length,
    parsed: dispositions.filter((d) => d.status === 'parsed').length,
    parseFailed: dispositions.filter((d) => d.status === 'parse-failed').length,
    cssScanned: dispositions.filter((d) => d.status === 'css').length,
    legacyRecorded: dispositions.filter((d) => d.status === 'legacy').length,
    unsupported: dispositions.filter((d) => d.status === 'unsupported').length,
    cacheWritten,
  };

  return { files: dispositions, summary };
}

/**
 * Async stub — wraps `scanWithCacheSync` via `Promise.resolve`.
 * Real async streaming I/O lands in Phase 6.
 */
export async function scanWithCache(opts: CacheAwareOptions): Promise<CacheAwareResult> {
  return scanWithCacheSync(opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Extensions that are handled by the CSS scanner. */
const CSS_EXTS = new Set(['.css', '.scss', '.less', '.sass', '.styl']);

/** Extensions that are handled by the parser. */
const PARSEABLE_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

/** Extensions that are never processed. */
const UNSUPPORTED_EXTS = new Set(['.json', '.md', '.txt', '.html', '.xml']);

function isCssExt(ext: string): boolean {
  return CSS_EXTS.has(ext);
}

function isParseableExt(ext: string): boolean {
  return PARSEABLE_EXTS.has(ext);
}

function isUnsupportedExt(ext: string): boolean {
  return UNSUPPORTED_EXTS.has(ext);
}

/** Classify a legacy file (non-parseable, non-CSS). */
function classifyLegacy(filePath: string): LegacySkipReason {
  try {
    const buf = fs.readFileSync(filePath);
    if (looksBinary(buf)) return 'binary-detected';
    return 'parse-error';
  } catch {
    return 'parse-error';
  }
}

/** Accumulated new CSS findings for this walk. */
/** Scan a single CSS file. */
function scanCssFile(
  file: RepoPath,
  oldCache: Map<string, string>,
  oldCssFindings: Map<string, CssFindingEntry[]>,
  newHashes: Map<string, string>,
  newCssFindings: Map<string, CssFindingEntry[]>,
): FileDisposition {
  const hash = sha256Sync(file.absolute);

  if (oldCache.get(file.relative) === hash) {
    // Cache hit: retrieve CSS findings from the CSS findings cache (R19 fix).
    const cachedFindings = oldCssFindings.get(file.relative);
    if (cachedFindings != null) {
      const cssFindings: CssFinding[] = cachedFindings.map((e) => ({
        selector: e.selector,
        line: e.line,
        column: e.column,
        confidence: e.confidence as 'low',
        rule: 'pending-rule' as const,
        snippet: e.snippet,
      }));
      return { file, status: 'cached', hash, cssFindings, durationMs: 0 };
    }
    return { file, status: 'cached', hash, durationMs: 0 };
  }

  // Read and scan.
  const source = fs.readFileSync(file.absolute, 'utf-8') as string;
  const result = scanCss(source, file.relative);

  newHashes.set(file.relative, hash);

  // Store CSS findings in the findings cache for future cache hits.
  if (result.findings.length > 0) {
    newCssFindings.set(
      file.relative,
      result.findings.map((f) => ({
        selector: f.selector,
        line: f.line,
        column: f.column,
        confidence: f.confidence as 'low' | 'medium' | 'high',
        snippet: f.snippet,
      })),
    );
  }

  return {
    file,
    status: 'css',
    hash,
    cssFindings: result.findings,
    durationMs: 0,
  };
}

/** Scan a single parseable file (JS/TS/JSX/TSX) synchronously. */
function scanParseableFileSync(
  file: RepoPath,
  oldCache: Map<string, string>,
  newHashes: Map<string, string>,
): FileDisposition {
  const hash = sha256Sync(file.absolute);

  if (oldCache.get(file.relative) === hash) {
    return { file, status: 'cached', hash, durationMs: 0 };
  }

  // Read file synchronously and parse.
  const source = fs.readFileSync(file.absolute, 'utf-8') as string;
  const parseResult = parseSource(source, path.extname(file.absolute).toLowerCase());
  newHashes.set(file.relative, hash);

  if (parseResult.ok) {
    return { file, status: 'parsed', hash, parseResult, durationMs: 0 };
  } else {
    return { file, status: 'parse-failed', hash, parseResult, durationMs: 0 };
  }
}

/** Synchronous sha256 wrapper (used in the sync scan path). */
function sha256Sync(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex');
}
