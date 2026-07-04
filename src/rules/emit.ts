/**
 * Helpers for building `Finding` objects with stable IDs.
 *
 * Uses `buildFindingId` from util/hashing.ts to satisfy the §9.4 contract:
 * finding IDs are path-sensitive, rule-sensitive, entity-sensitive, and
 * line-number-insensitive (stable across edits that only shift line numbers).
 *
 * ## Usage
 *
 * ```ts
 * import { emitFinding } from './emit.js';
 *
 * emitFinding({
 *   rule: 'WX-IMPORT',
 *   filePath: 'src/boot.js',
 *   astPath: ['Program', 'body', 0, 'sourceType'],
 *   entityId: 'webix',
 *   spanStart: node.start!,
 *   spanEnd: node.end!,
 *   source: fileSource,
 *   confidence: 'high',
 *   data: { entryStyle: 'module' },
 * });
 * ```
 */

import type { Confidence, Finding } from './types.js';
import { buildFindingId, type FindingIdInputs } from '../util/hashing.js';

/**
 * Options for `emitFinding`.
 */
export interface EmitOptions {
  /** Rule ID, e.g. `'WX-IMPORT'`. */
  rule: string;
  /** Repo-relative path, e.g. `'src/boot.js'`. */
  filePath: string;
  /**
   * AST path from Program root to the matched node.
   * Used to make the finding ID stable across edits that shift line numbers.
   */
  astPath: readonly (string | number)[];
  /** The entity identifier (widget id, collection name, etc.) */
  entityId: string;
  /** Byte offset of the first character. */
  spanStart: number;
  /** Byte offset one past the last character. */
  spanEnd: number;
  /** The full source text of the file. */
  source: string;
  /** Confidence level. */
  confidence: Confidence;
  /** Risk score (0–3). M1 rules always emit `0`. */
  risk?: 0 | 1 | 2 | 3;
  /** Optional suggested action. */
  suggestedAction?: string;
  /** Optional rule-specific extra data. */
  data?: Record<string, unknown>;
}

/**
 * Build a `Finding` with a stable `findingId` computed from the rule,
 * AST path, and entity ID.
 *
 * The snippet is extracted from `source` using the span offsets,
 * trimmed to 200 characters.
 */
export function emitFinding(opts: EmitOptions): Finding {
  const {
    rule,
    filePath,
    astPath,
    entityId,
    spanStart,
    spanEnd,
    source,
    confidence,
    risk = 0,
    suggestedAction = '',
    data,
  } = opts;

  const findingId = buildFindingId(
    { rule, astPath, entityId } satisfies FindingIdInputs,
    filePath,
  );

  const snippet = extractSnippet(source, spanStart, spanEnd);

  return {
    findingId,
    rule,
    filePath,
    spanStart,
    spanEnd,
    entityId,
    snippet,
    confidence,
    risk,
    suggestedAction,
    data,
  };
}

/**
 * Extract a snippet from `source` using byte offsets, trimmed to 200 chars.
 * Falls back to the whole source if offsets are out of bounds.
 */
function extractSnippet(source: string, start: number, end: number): string {
  if (start < 0 || end <= start || end > source.length) {
    return source.slice(0, 200);
  }
  const raw = source.slice(start, end);
  return raw.length > 200 ? raw.slice(0, 197) + '...' : raw;
}
