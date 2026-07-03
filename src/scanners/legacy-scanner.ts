/**
 * Legacy file classifier — categorizes files that cannot be parsed or
 * are otherwise unsuitable for AST analysis.
 *
 * Phase 4 ships a classifier (not a scanner). These records are aggregated
 * by `cache-aware.ts` (4D) and exposed in the inventory summary.
 * No findings are emitted in Phase 4.
 */

/** Why a file was classified as legacy. */
export type LegacySkipReason = 'parse-error' | 'binary-detected' | 'too-large';

/** A record for a file that was classified as legacy. */
export interface LegacyRecord {
  /** Repo-relative path to the file. */
  relative: string;
  /** Why the file was skipped. */
  reason: LegacySkipReason;
  /** Free-form detail (e.g. parser error message). */
  detail?: string;
}

/** Result of scanning a file as legacy. */
export interface LegacyScanResult {
  ok: true;
  skipped: LegacyRecord[];
}

/**
 * Create a legacy record for a file.
 *
 * @param relative - Repo-relative path.
 * @param reason   - Why the file was classified as legacy.
 * @param detail   - Optional free-form detail.
 */
export function recordLegacyFile(
  relative: string,
  reason: LegacySkipReason,
  detail?: string,
): LegacyRecord {
  return { relative, reason, detail };
}

/**
 * Classify a buffer as binary or text.
 *
 * Uses the NUL-byte heuristic: a file is binary if its first 8 KB contains
 * any NUL (`\0`) byte. This is a robust heuristic for most binary formats.
 *
 * @param buf - The file content buffer.
 */
export function looksBinary(buf: Buffer): boolean {
  // Only inspect the first 8 KB — files that are text in the first 8 KB
  // but binary after are treated as text (the heuristic is conservative).
  const sample = buf.subarray(0, 8192);
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}
