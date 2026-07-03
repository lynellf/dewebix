/**
 * annotate-webix-usage helper — comment-only handoff aid
 * Per m4-codemods.md §5 Task M4.7
 */

import { readFileSync } from 'node:fs';
import type { FileChange } from '../manifest.js';

export interface AnnotateOptions {
  filePaths: string[];
  dryRun?: boolean;
}

/** Add comment header documenting Webix usage to each file */
export function annotateFiles(opts: AnnotateOptions): FileChange[] {
  const changes: FileChange[] = [];

  for (const file of opts.filePaths) {
    let content: string;
    try {
      content = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }

    if (content.includes('@migration-annotated')) {
      changes.push({ path: file, action: 'skip', reason: 'Already annotated' });
      continue;
    }

    const annotated = addMigrationHeader(content);
    changes.push({ path: file, action: 'modify', diff: annotated });
    changes.push({ path: file, action: 'skip', reason: 'Added @migration-annotated header' });
  }

  return changes;
}

function addMigrationHeader(content: string): string {
  const marker = ' * @migration-annotated by dewebix 0.1.0';
  if (content.startsWith('/**')) {
    // Insert into existing JSDoc
    const endIdx = content.indexOf('*/');
    if (endIdx > 0) {
      const insertIdx = content.lastIndexOf('\n', endIdx);
      return content.slice(0, insertIdx) + marker + '\n' + content.slice(insertIdx);
    }
  }
  // Add at top as single-line comment
  return `// @migration-annotated by dewebix 0.1.0\n${content}`;
}
