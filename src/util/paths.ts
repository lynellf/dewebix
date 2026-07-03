/**
 * Path utilities for dewebix scanner framework.
 *
 * All relative paths are normalized to POSIX style (forward slashes)
 * regardless of the host OS. This ensures stable finding IDs (§9.4) and
 * cross-platform compatibility.
 */

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/**
 * Platform-native representation of a file inside a repo.
 * The `relative` field is always POSIX-style (forward slashes) for
 * stable use as a finding-ID component.
 */
export interface RepoPath {
  absolute: string;
  relative: string;
  /** Optional inode for symlink-loop detection. */
  inode?: number;
}

/**
 * Convert an absolute path to a repo-relative path, normalized to POSIX style.
 *
 * Examples (POSIX host):
 *   toRepoRelative('/repo', '/repo/src/foo/bar.ts') → 'src/foo/bar.ts'
 *
 * Examples (Windows host):
 *   toRepoRelative('C:\\repo', 'C:\\repo\\src\\foo\\bar.ts') → 'src/foo/bar.ts'
 *
 * @param repoRoot  - The root directory of the repo (platform-native).
 * @param absolutePath - An absolute path to a file or directory inside the repo.
 */
export function toRepoRelative(repoRoot: string, absolutePath: string): string {
  const rel = path.relative(repoRoot, absolutePath);
  // Normalize backslashes → forward slashes for cross-platform stability.
  return normalizeRepoPath(rel);
}

/**
 * Normalize a path string to POSIX style (forward slashes, no `./` prefix).
 *
 * @param p - Any path string.
 */
export function normalizeRepoPath(p: string): string {
  // Replace backslashes with forward slashes (Windows → POSIX).
  let normalized = p.replace(/\\/g, '/');
  // Strip leading `./` if present.
  if (normalized.startsWith('./')) {
    normalized = normalized.slice(2);
  }
  return normalized;
}

/**
 * Compute the sha256 hex digest of a file by streaming its content.
 *
 * @param filePath - Absolute path to the file.
 * @returns Lowercase 64-character hex sha256.
 * @throws {NodeJS.ErrnoException} With code `'ENOENT'` if the file does not exist.
 * @throws {NodeJS.ErrnoException} With code `'EISDIR'` if the path is a directory.
 */
export async function sha256File(filePath: string): Promise<string> {
  const content = await fs.readFile(filePath) as Buffer;
  return sha256Buffer(content);
}

/**
 * Synchronously compute the sha256 hex digest of an in-memory buffer or string.
 *
 * @param buf - A Buffer or string.
 * @returns Lowercase 64-character hex sha256.
 */
export function sha256Buffer(buf: Buffer | string): string {
  return createHash('sha256').update(buf as string, 'utf-8').digest('hex');
}

/**
 * Test whether a candidate path is inside the repo root.
 *
 * Returns true if `candidate` equals `repoRoot` or is a descendant of it.
 * Returns false for sibling paths, parent directories, or absolute paths
 * outside the repo root (e.g. `/etc/passwd`).
 *
 * @param repoRoot  - The root directory (absolute, platform-native).
 * @param candidate - The path to test (absolute or relative).
 */
export function isInsideRepo(repoRoot: string, candidate: string): boolean {
  // Normalize both to absolute, platform-native paths.
  const absRoot = path.resolve(repoRoot);
  const absCandidate = path.isAbsolute(candidate)
    ? path.resolve(candidate)
    : path.resolve(absRoot, candidate);

  const rel = path.relative(absRoot, absCandidate);
  // If relative starts with '..', the candidate is outside the root.
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}
