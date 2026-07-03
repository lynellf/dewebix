/**
 * remove-dead-webix-imports helper — drop imports not referenced after other codemods
 * Per m4-codemods.md §5 Task M4.7
 */

import { readFileSync } from 'node:fs';
import type { FileChange } from '../manifest.js';

export interface RemoveDeadImportsOptions {
  filePaths: string[];
  dryRun?: boolean;
}

/** Remove webix imports that are no longer referenced */
export function removeDeadWebixImports(opts: RemoveDeadImportsOptions): FileChange[] {
  const changes: FileChange[] = [];

  for (const file of opts.filePaths) {
    let content: string;
    try {
      content = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }

    // Find webix imports
    const IMPORT_PATTERN = /import\s+(?:{[^}]*}\s+from\s+)?['"](?:webix|@webix\/[^'"]+)['"]/g;
    const imports = [...content.matchAll(IMPORT_PATTERN)];

    if (imports.length === 0) {
      changes.push({ path: file, action: 'skip', reason: 'No webix imports found' });
      continue;
    }

    // Check if any webix/$$ symbols are still used after removing imports
    const USAGE_PATTERN = /\b(webix|$$)\b/g;
    const usages = [...content.matchAll(USAGE_PATTERN)];

    if (usages.length > 0) {
      changes.push({
        path: file,
        action: 'skip',
        reason: `Still has ${usages.length} webix/$$ reference(s) — not safe to remove imports`,
      });
      continue;
    }

    // Remove import lines
    let newContent = content;
    for (const imp of imports.reverse()) {
      // Remove the whole line
      newContent = newContent.replace(new RegExp(escRegex(imp[0]) + '[\\r\\n]?', 'g'), '');
    }

    changes.push({ path: file, action: 'modify', diff: newContent });
    changes.push({ path: file, action: 'skip', reason: `Removed ${imports.length} dead webix import(s)` });
  }

  return changes;
}

function escRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
