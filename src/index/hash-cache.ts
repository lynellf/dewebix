/**
 * File-hash cache backed by a JSON file on disk.
 *
 * Maps repo-relative file paths → content hashes. Corruption is handled
 * by logging the incident and returning a fresh empty cache; callers
 * are expected to re-populate the cache on next sweep.
 *
 * Forward-compatible: unknown top-level keys in the JSON are preserved
 * across read/write cycles.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { HashCacheError } from './errors.js';

/** Shape of the on-disk cache file. */
interface HashCacheData {
  v: number; // format version
  hashes: Record<string, string>;
  // Phase 5 (R19 fix): CSS findings per CSS file, keyed by repo-relative path.
  // Allows WX-CSS-SELECTOR rule visitors to retrieve findings on cache hits
  // without re-scanning the file.
  cssFindings?: Record<string, CssFindingJson[]>;
  // Forward-compat: extra keys are allowed and preserved.
  [extraKey: string]: unknown;
}

/** Simplified CSS finding shape stored in JSON (without the TypeScript `rule` field). */
interface CssFindingJson {
  s: string;  // selector (without leading dot)
  l: number;  // line (1-indexed)
  c: number;  // column (0-indexed)
  conf: string; // confidence
  snip: string; // snippet
  // Index signature allows casting to Record<string, unknown>.
  [key: string]: unknown;
}

const CURRENT_VERSION = 2; // v2: includes cssFindings map
const DEFAULT_FILE = '.dewebix/hash-cache.json';

/**
 * Read the hash cache from disk.
 *
 * If the file does not exist, returns an empty cache.
 * If the file is corrupt or unreadable, logs the error and returns
 * a fresh empty cache (never throws to callers).
 *
 * @param cachePath - Path to the JSON cache file.
 */
export function readHashCache(cachePath = DEFAULT_FILE): Map<string, string> {
  if (!existsSync(cachePath)) {
    return new Map<string, string>();
  }

  try {
    const raw = readFileSync(cachePath, 'utf-8');
    const data = JSON.parse(raw) as HashCacheData;

    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      throw new HashCacheError('HASH_CACHE_CORRUPT', 'Cache file root must be an object');
    }

    // Normalize v1 → v2 cache on read.
    const hashes = data['hashes'];
    if (typeof hashes !== 'object' || hashes === null || Array.isArray(hashes)) {
      throw new HashCacheError('HASH_CACHE_CORRUPT', '"hashes" field must be a plain object');
    }

    const result = new Map<string, string>();
    for (const [k, v] of Object.entries(hashes)) {
      if (typeof v !== 'string') {
        throw new HashCacheError(
          'HASH_CACHE_CORRUPT',
          `Expected string hash for key '${k}', got ${typeof v}`,
        );
      }
      result.set(k, v);
    }

    return result;
  } catch (err) {
    if (err instanceof HashCacheError) {
      // Corruption: log and return fresh cache.
      console.warn(`[hash-cache] ${err.message}; starting with empty cache`);
    } else {
      console.warn(`[hash-cache] Error reading cache: ${(err as Error).message}; starting with empty cache`);
    }
    return new Map<string, string>();
  }
}

/**
 * Write the hash cache to disk.
 *
 * Preserves any top-level keys in the existing file that are not part of
 * the known schema (forward-compat).
 *
 * @param cache - Map of repo-relative paths → content hashes.
 * @param cachePath - Path to the JSON cache file.
 * @throws HashCacheError on write failure.
 */
export function writeHashCache(cache: Map<string, string>, cachePath = DEFAULT_FILE): void {
  const dir = dirname(cachePath);
  if (!existsSync(dir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (err) {
      throw new HashCacheError(
        'HASH_CACHE_WRITE',
        `Cannot create directory '${dir}': ${(err as Error).message}`,
      );
    }
  }

  // Read existing data to preserve forward-compat keys.
  let existingExtra: Record<string, unknown> = {};
  if (existsSync(cachePath)) {
    try {
      const raw = readFileSync(cachePath, 'utf-8');
      const data = JSON.parse(raw) as HashCacheData;
      for (const [k, v] of Object.entries(data)) {
        if (k !== 'v' && k !== 'hashes') {
          existingExtra[k] = v;
        }
      }
    } catch {
      // Ignore errors — we'll write fresh.
    }
  }

  const data: HashCacheData = {
    v: CURRENT_VERSION,
    hashes: Object.fromEntries(cache),
    ...existingExtra,
  };

  try {
    writeFileSync(cachePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  } catch (err) {
    throw new HashCacheError(
      'HASH_CACHE_WRITE',
      `Failed to write cache to '${cachePath}': ${(err as Error).message}`,
    );
  }
}

// ─── CSS findings cache (Phase 5 carry-forward, R19 fix) ────────────────────

/**
 * Minimal CSS finding shape for JSON serialization.
 * The `rule` field is always `'pending-rule'` at this stage (promoted by
 * WX-CSS-SELECTOR in Phase 5 rule visitors).
 */
export interface CssFindingEntry {
  selector: string;
  line: number;
  column: number;
  confidence: 'low' | 'medium' | 'high';
  snippet: string;
}

/**
 * Read the CSS findings cache from disk.
 *
 * Returns a map from repo-relative path → CSS findings array.
 * If the file does not exist or is corrupt, returns an empty map.
 *
 * @param cachePath - Path to the JSON cache file.
 */
export function readCssFindingsCache(
  cachePath = DEFAULT_FILE,
): Map<string, CssFindingEntry[]> {
  if (!existsSync(cachePath)) {
    return new Map<string, CssFindingEntry[]>();
  }

  try {
    const raw = readFileSync(cachePath, 'utf-8');
    const data = JSON.parse(raw) as HashCacheData;
    const entries = data['cssFindings'];
    if (!entries || typeof entries !== 'object') {
      return new Map<string, CssFindingEntry[]>();
    }

    const result = new Map<string, CssFindingEntry[]>();
    for (const [k, v] of Object.entries(entries)) {
      if (!Array.isArray(v)) continue;
      result.set(
        k,
        v.map((item): CssFindingEntry | null => {
          if (!item || typeof item !== 'object') return null;
          const i = item as unknown as Record<string, unknown>;
          if (
            typeof i['s'] !== 'string' ||
            typeof i['l'] !== 'number' ||
            typeof i['c'] !== 'number' ||
            typeof i['conf'] !== 'string' ||
            typeof i['snip'] !== 'string'
          ) {
            return null;
          }
          return {
            selector: i['s'] as string,
            line: i['l'] as number,
            column: i['c'] as number,
            confidence: i['conf'] as 'low' | 'medium' | 'high',
            snippet: i['snip'] as string,
          };
        }).filter(Boolean) as CssFindingEntry[],
      );
    }
    return result;
  } catch {
    return new Map<string, CssFindingEntry[]>();
  }
}

/**
 * Write the CSS findings cache to disk.
 *
 * Merges with any existing cssFindings in the on-disk file (preserving
 * findings for files not seen in this walk).
 *
 * @param newFindings - Map from repo-relative path → CSS findings.
 * @param cachePath   - Path to the JSON cache file.
 */
export function writeCssFindingsCache(
  newFindings: Map<string, CssFindingEntry[]>,
  cachePath = DEFAULT_FILE,
): void {
  // Read existing to merge.
  const existing = readCssFindingsCache(cachePath);
  for (const [k, v] of newFindings) {
    existing.set(k, v);
  }

  // Read full cache file to preserve hashes + other keys.
  let base: HashCacheData = { v: CURRENT_VERSION, hashes: {} };
  if (existsSync(cachePath)) {
    try {
      base = JSON.parse(readFileSync(cachePath, 'utf-8') as string) as HashCacheData;
    } catch {
      // Ignore; we'll write what we have.
    }
  }

  // Serialize cssFindings as compact JSON map.
  const cssFindingsObj: Record<string, CssFindingJson[]> = {};
  for (const [k, findings] of existing) {
    cssFindingsObj[k] = findings.map((f) => ({
      s: f.selector,
      l: f.line,
      c: f.column,
      conf: f.confidence,
      snip: f.snippet,
    }));
  }

  const data: HashCacheData = {
    ...base,
    v: CURRENT_VERSION,
    cssFindings: cssFindingsObj,
  };

  const dir = dirname(cachePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  try {
    writeFileSync(cachePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  } catch (err) {
    throw new HashCacheError(
      'HASH_CACHE_WRITE',
      `Failed to write cssFindings to '${cachePath}': ${(err as Error).message}`,
    );
  }
}
