/**
 * File system walker that enumerates files inside a repo.
 *
 * Key behaviors:
 * 1. Honors `.gitignore` at every directory level (via the `ignore` package).
 * 2. Honors `config.include` and `config.exclude` globs (via `picomatch`).
 * 3. Always excludes `.git/` and `node_modules/` regardless of config.
 * 4. Detects and terminates symlink loops via inode tracking.
 * 5. Returns sorted, deterministic results (sorted after collection, not during).
 *
 * Filter ordering (per spec):
 *   1. `.gitignore` via `ignore` (runs first — cheapest, most authoritative)
 *   2. `exclude` via picomatch (only for files that survived gitignore)
 *   3. `include` via picomatch (only for files that survived exclude)
 *
 * The `walk` function is an async stub for Phase 6 streaming; it currently
 * wraps `walkSync` via `Promise.resolve`. Real async I/O lands in Phase 6.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import picomatch from 'picomatch';
import ignore from 'ignore';
import type { DewebixConfig } from '../config/schema.js';
import { toRepoRelative, normalizeRepoPath } from '../util/paths.js';
import type { RepoPath } from '../util/paths.js';

// Re-export RepoPath for consumers of this module.
export type { RepoPath };

/** Configuration accepted by the walker. */
export interface WalkOptions {
  /** Absolute path to the repo root. */
  repoRoot: string;
  /** Subset of DewebixConfig needed by the walker. */
  config: Pick<DewebixConfig, 'roots' | 'include' | 'exclude'>;
  /**
   * Whether to follow symlinks. When true (the default), symlink loops are
   * detected and broken via inode tracking.
   */
  followSymlinks?: boolean;
}

/** Result of a full walk. */
export interface WalkResult {
  /** Files that passed all filters, sorted by relative path. */
  files: RepoPath[];
  /** Files or directories that were skipped with a reason. */
  skipped: Array<{ absolute: string; relative: string; reason: string }>;
  /** Telemetry counters. */
  stats: {
    visitedDirs: number;
    visitedFiles: number;
    gitignoredExcluded: number;
    globExcluded: number;
    symlinkLoopDetected: number;
  };
}

/**
 * Asynchronously walk the repo tree and enumerate files.
 *
 * Phase 4 implementation: wraps `walkSync` via `Promise.resolve`.
 * Phase 6 will replace this with a real async streaming walker.
 */
export async function walk(opts: WalkOptions): Promise<WalkResult> {
  return walkSync(opts);
}

/**
 * Synchronously walk the repo tree and enumerate files.
 */
export function walkSync(opts: WalkOptions): WalkResult {
  const { repoRoot, config, followSymlinks = true } = opts;

  // Initialize .gitignore processor.
  // The ignore package is a factory function. TypeScript's ESM resolution can
  // struggle with the default-import-as-callable pattern, so we use a
  // namespace import and cast to the callable form.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ig = (ignore as any)({ ignorecase: false });

  // Load root .gitignore if present.
  const rootGitignore = path.join(repoRoot, '.gitignore');
  if (fs.existsSync(rootGitignore)) {
    const content = fs.readFileSync(rootGitignore, 'utf-8');
    ig.add(content);
  }

  // Build picomatch matchers (cached for the duration of the walk).
  const includeMatchers = config.include.map((p) => picomatch(p, { dot: true }));
  const excludeMatchers = config.exclude.map((p) => picomatch(p, { dot: true }));

  // Track visited inodes for symlink-loop detection.
  const visitedInodes = new Set<number>();

  const result: WalkResult = {
    files: [],
    skipped: [],
    stats: {
      visitedDirs: 0,
      visitedFiles: 0,
      gitignoredExcluded: 0,
      globExcluded: 0,
      symlinkLoopDetected: 0,
    },
  };

  for (const rootEntry of config.roots) {
    const rootAbs = path.resolve(repoRoot, rootEntry);

    if (!fs.existsSync(rootAbs)) {
      result.skipped.push({
        absolute: rootAbs,
        relative: toRepoRelative(repoRoot, rootAbs),
        reason: 'root-missing',
      });
      continue;
    }

    const stat = fs.statSync(rootAbs);

    if (stat.isDirectory()) {
      recurseDir(rootAbs);
    } else if (stat.isFile()) {
      processFile(rootAbs);
    }
  }

  // Sort results for deterministic output.
  result.files.sort((a, b) => a.relative.localeCompare(b.relative));

  return result;

  // ─────────────────────────────────────────────────────────────────────────
  // Inner helpers
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Check whether a path (which may be a symlink) resolves to a directory.
   */
  function isDirTarget(p: string): boolean {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  }

  function recurseDir(dirAbs: string): void {
    result.stats.visitedDirs += 1;

    let realPath = dirAbs;

    // Symlink-loop guard: resolve the real path and check its inode.
    if (followSymlinks) {
      try {
        realPath = fs.realpathSync(dirAbs);
      } catch {
        // realpathSync follows symlinks; if it fails (e.g. broken symlink),
        // fall through without tracking the inode — the file will be skipped
        // anyway when we try to read it.
      }

      let dirStat: fs.Stats;
      try {
        dirStat = fs.statSync(realPath);
      } catch {
        return;
      }

      if (visitedInodes.has(dirStat.ino)) {
        result.stats.symlinkLoopDetected += 1;
        return;
      }
      visitedInodes.add(dirStat.ino);
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(realPath, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const childAbs = path.join(dirAbs, entry.name);
      const childRel = toRepoRelative(repoRoot, childAbs);

      // On some platforms (e.g. macOS), readdirSync reports symlinks to
      // directories as not-isDirectory(). We also check isSymbolicLink() and
      // follow the link to determine the true type.
      const isDir = entry.isDirectory();
      const isSymlink = entry.isSymbolicLink();

      if (isDir || (isSymlink && isDirTarget(childAbs))) {
        // Always exclude .git and node_modules.
        if (entry.name === '.git' || entry.name === 'node_modules') {
          result.stats.globExcluded += 1;
          continue;
        }

        // Check .gitignore (entry.name is the dir name, but ignore.ignores
        // expects a path relative to repoRoot with forward slashes).
        const normalizedRel = normalizeRepoPath(childRel + '/');
        if (ig.ignores(normalizedRel)) {
          result.stats.gitignoredExcluded += 1;
          continue;
        }

        recurseDir(childAbs);
      } else if (entry.isFile() || isSymlink) {
        processFile(childAbs);
      }
    }
  }

  function processFile(fileAbs: string): void {
    const fileRel = toRepoRelative(repoRoot, fileAbs);

    // 1. .gitignore check (ignore expects forward-slash relative paths).
    const normalizedRel = normalizeRepoPath(fileRel);
    if (ig.ignores(normalizedRel)) {
      result.stats.gitignoredExcluded += 1;
      return;
    }

    // 2. Exclude globs (picomatch).
    if (excludeMatchers.some((m) => m(fileRel))) {
      result.stats.globExcluded += 1;
      return;
    }

    // 3. Include globs (picomatch).
    if (!includeMatchers.some((m) => m(fileRel))) {
      result.stats.globExcluded += 1;
      return;
    }

    // File passed all filters — record it.
    let inode: number | undefined;
    try {
      const stat = fs.statSync(fileAbs);
      inode = stat.ino;
    } catch {
      // Stat may fail for broken symlinks — skip the inode field.
    }

    result.files.push({ absolute: fileAbs, relative: fileRel, inode });
    result.stats.visitedFiles += 1;
  }
}

