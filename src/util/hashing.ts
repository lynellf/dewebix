/**
 * Stable finding-ID hashing per spec §9.4.
 *
 * Finding IDs are used to deduplicate findings across sweeps and to
 * provide stable references in the migration ledger. The hash is:
 * - Path-sensitive (file path is part of the full ID, not this module)
 * - Rule-sensitive (different rules → different IDs)
 * - Entity-sensitive (same rule + path, different entity → different ID)
 * - AST-path-sensitive (but line-number-insensitive — line numbers are
 *   stripped from the AST path before hashing)
 *
 * The NUL separator (`\0`) between fields prevents ambiguous concatenation
 * (e.g. rule="WX-A", astPath=["B"], entityId="C" vs
 *       rule="WX",  astPath=["A.B"], entityId="C")
 */

import { createHash } from 'node:crypto';

/**
 * Inputs required to compute a finding ID hash.
 */
export interface FindingIdInputs {
  /** Rule identifier, e.g. `'WX-IMPORT'` */
  rule: string;
  /**
   * AST path as an array of segment names and array indices.
   * Line numbers are stripped automatically (only structural path matters).
   *
   * Example: `['Program', 'body', 0, 'declarations']`
   */
  astPath: readonly (string | number)[];
  /** Human-usable entity identifier, e.g. `'myComponent'` or `'dataView:orders'` */
  entityId: string;
}

/**
 * Compute the 8-character hex suffix of the full finding ID.
 *
 * This is the hash-only portion — the rule and path are prepended by
 * `buildFindingId` to form the full §9.4 identifier.
 *
 * @param inputs - Rule, AST path, and entity ID.
 * @returns 8-character lowercase hex string.
 */
export function findingIdHash(inputs: FindingIdInputs): string {
  const normalizedAstPath = inputs.astPath.join('.');
  // NUL separator prevents field-concatenation collisions.
  const payload = `${inputs.rule}\u0000${normalizedAstPath}\u0000${inputs.entityId}`;
  return createHash('sha1').update(payload, 'utf-8').digest('hex').slice(0, 8);
}

/**
 * Build the full §9.4 finding ID: `<rule>:<repo-relative-path>:<8-char-hash>`.
 *
 * @param inputs    - Rule, AST path, and entity ID.
 * @param repoRelativePath - Repo-relative path to the file (POSIX-style).
 * @returns Full finding ID string matching `^<rule>:<path>:<8-hex>$`.
 */
export function buildFindingId(
  inputs: FindingIdInputs,
  repoRelativePath: string,
): string {
  // Normalize path separators to forward slashes for consistency.
  const normalizedPath = repoRelativePath.replace(/\\/g, '/');
  return `${inputs.rule}:${normalizedPath}:${findingIdHash(inputs)}`;
}
