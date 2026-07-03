/**
 * Codemod change manifest schema
 * Per m4-codemods.md §3
 */

export type CodemodKind =
  | 'refactor/scaffold'
  | 'refactor/ids'
  | 'refactor/proxy'
  | 'refactor/template'
  | 'refactor/wrapper'
  | 'helper/annotate-webix-usage'
  | 'helper/extract-data-fetch'
  | 'helper/extract-event-handlers'
  | 'helper/remove-dead-webix-imports'
  | 'helper/experimental-layout-skeleton'
  | 'unknown';

export interface FileChange {
  path: string;
  action: 'create' | 'modify' | 'delete' | 'skip';
  reason?: string;
  // For dry-run display
  diff?: string;
}

export interface CodemodManifest {
  version: '1.0';
  codemod: CodemodKind;
  dryRun: boolean;
  timestamp: string;
  changes: FileChange[];
  stats: {
    created: number;
    modified: number;
    skipped: number;
    deleted: number;
  };
}

export function createManifest(
  codemod: CodemodKind,
  dryRun: boolean,
  changes: FileChange[],
): CodemodManifest {
  const stats = {
    created: changes.filter((c) => c.action === 'create').length,
    modified: changes.filter((c) => c.action === 'modify').length,
    skipped: changes.filter((c) => c.action === 'skip').length,
    deleted: changes.filter((c) => c.action === 'delete').length,
  };
  return {
    version: '1.0',
    codemod,
    dryRun,
    timestamp: new Date().toISOString(),
    changes,
    stats,
  };
}
