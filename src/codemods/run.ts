/**
 * Codemod orchestrator runner
 * Per m4-codemods.md §3 / Task M4.1
 *
 * Common scaffolding: dry-run / write / manifest emission
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { gate, gatingError, GatingDecision } from './gating.js';
import {
  createManifest,
  type CodemodKind,
  type FileChange,
  type CodemodManifest,
} from './manifest.js';
import { wrapWithGeneratedHeader } from './recast-print.js';
import type { CodemodContext } from './context.js';

export interface RunOptions {
  dryRun?: boolean;
  allowDirty?: boolean;
  cwd?: string;
  version?: string;
  codemod?: CodemodKind;
  /** Optional codemod context. */
  ctx?: CodemodContext;
}

export interface RunResult {
  manifest: CodemodManifest;
  gating: GatingDecision | null;
  filesWritten: string[];
}

/** Apply changes (write to disk) */
export async function applyChanges(changes: FileChange[], opts: RunOptions): Promise<string[]> {
  const written: string[] = [];
  for (const change of changes) {
    if (change.action === 'skip' || change.action === 'delete') continue;
    if (!change.path) continue;
    if (change.action === 'create' || change.action === 'modify') {
      // Ensure parent directory exists before writing.
      const dir = change.path.includes('/') ? change.path.replace(/\/[^/]+$/, '') : '';
      if (dir) mkdirSync(dir, { recursive: true });
      let content = change.diff ?? '';
      if (change.action === 'create' && opts.version && opts.codemod) {
        content = wrapWithGeneratedHeader(
          content,
          opts.version ?? '0.1.0',
          opts.codemod ?? 'unknown',
        );
      }
      writeFileSync(change.path, content, 'utf-8');
      written.push(change.path);
    }
  }
  return written;
}

/** Run a codemod with gating, dry-run, and manifest */
export async function runCodemod(changes: FileChange[], opts: RunOptions = {}): Promise<RunResult> {
  const { dryRun = true, allowDirty = false, cwd = process.cwd(), codemod = 'unknown' } = opts;

  // Gate check
  const pathsToWrite = changes
    .filter((c) => c.action === 'create' || c.action === 'modify')
    .map((c) => c.path);

  const gatingDecision = gate(pathsToWrite, { allowDirty, cwd });

  if (!gatingDecision.allowed) {
    console.error(gatingError(gatingDecision));
    const manifest = createManifest(codemod, dryRun, changes);
    return { manifest, gating: gatingDecision, filesWritten: [] };
  }

  const manifest = createManifest(codemod, dryRun, changes);

  if (dryRun) {
    // Print unified diff for each change
    for (const change of changes) {
      if (change.diff) {
        console.log(`--- ${change.path} (${change.action})`);
        console.log(change.diff);
        console.log('');
      }
    }
  } else {
    const written = await applyChanges(changes, opts);
    return { manifest, gating: gatingDecision, filesWritten: written };
  }

  return { manifest, gating: gatingDecision, filesWritten: [] };
}

/** Print manifest summary to console */
export function printManifest(manifest: CodemodManifest): void {
  const { stats, codemod, dryRun } = manifest;
  const action = dryRun ? '(dry-run — no files written)' : '(written)';
  console.log(
    JSON.stringify(
      {
        codemod,
        action,
        stats,
        generatedAt: manifest.timestamp,
      },
      null,
      2,
    ),
  );
}

/** Unified diff line for display */
export function unifiedDiff(path: string, oldLines: string[], newLines: string[]): string {
  const diffLines: string[] = [];
  diffLines.push(`--- a/${path}`);
  diffLines.push(`+++ b/${path}`);

  const hunks = computeHunks(oldLines, newLines);
  for (const hunk of hunks) {
    for (const line of hunk) {
      diffLines.push(line);
    }
  }

  return diffLines.join('\n');
}

/** Compute diff hunks between old and new */
function computeHunks(oldLines: string[], newLines: string[]): string[][] {
  const hunks: string[][] = [];
  let i = 0;
  let j = 0;
  let hunkStart = 0;
  let hunkLines: string[] = [];

  while (i < oldLines.length || j < newLines.length) {
    const oldLine = oldLines[i];
    const newLine = newLines[j];

    if (oldLine === newLine) {
      if (hunkLines.length > 0) {
        hunks.push(hunkLines);
        hunkLines = [];
      }
      hunkStart = j + 1;
      i++;
      j++;
    } else if (oldLine !== undefined && newLine !== undefined) {
      hunkLines.push(`- ${oldLine}`);
      hunkLines.push(`+ ${newLine}`);
      i++;
      j++;
    } else if (oldLine !== undefined) {
      hunkLines.push(`- ${oldLine}`);
      i++;
    } else if (newLine !== undefined) {
      hunkLines.push(`+ ${newLine}`);
      j++;
    }
  }

  void hunkStart; // suppress unused warning (available for future use)
  if (hunkLines.length > 0) hunks.push(hunkLines);
  return hunks;
}
