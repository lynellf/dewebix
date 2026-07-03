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
  // Forward-compat: extra keys are allowed and preserved.
  [extraKey: string]: unknown;
}

const CURRENT_VERSION = 1;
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
