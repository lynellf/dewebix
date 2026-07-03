/**
 * refactor template codemod — convert #prop# templates to JSX render functions
 * Per m4-codemods.md §5 Task M4.5 / spec §12.4
 */

import { readFileSync } from 'node:fs';
import type { FileChange } from './manifest.js';

export interface TemplateOptions {
  filePaths: string[];
  outDir?: string;
  dryRun?: boolean;
}

/** Match Webix template strings: #prop# placeholders */
const PROP_PLACEHOLDER = /#([^#]+)#/g;
/** Match inline event handlers in templates: onClick={...} */
const EVENT_HANDLER = /\bon([a-zA-Z]+)\s*=\s*\{([^}]+)\}/g;

function camelCase(s: string): string {
  return s.replace(/[-_](.)/g, (_, c) => c.toUpperCase());
}

function propToJsx(prop: string): string {
  // e.g. title → {title}  |  data.name → {data.name}
  return `{${prop}}`;
}

/** Convert template string content to JSX */
function convertTemplate(templateContent: string, entityId: string): string {
  // Replace #prop# placeholders
  const withPlaceholders = templateContent.replace(PROP_PLACEHOLDER, (_, prop) =>
    propToJsx(prop.trim()),
  );

  // Mark inline event handlers as TODOs
  const withEventHandlers = withPlaceholders.replace(
    EVENT_HANDLER,
    (_, eventName, handler) => {
      return `on${camelCase(eventName)}={() => { /* DEWEBIX-TODO[WX-EVENT-HANDLER:${entityId}] ${handler} */ }}`;
    },
  );

  return withEventHandlers;
}

/** Process a file and convert template expressions */
export function processTemplateFile(content: string, filePath: string, entityId: string): {
  content: string;
  changes: string[];
} {
  const changes: string[] = [];

  // Find all template strings
  const templateStrings = [...content.matchAll(/template\s*:\s*(['"`])([^'"`\n]+)\1/g)];
  const templateObjects = [...content.matchAll(/template\s*:\s*function\s*\([^)]*\)\s*\{([^}]+)\}/g)];

  let newContent = content;

  for (const match of templateStrings) {
    const original = match[2];
    const converted = convertTemplate(original, entityId);
    if (converted !== original) {
      changes.push(`${filePath}: converted template: "${original.slice(0, 40)}..."`);
      newContent = newContent.replace(match[0], `template: \`${converted}\``);
    }
  }

  for (const match of templateObjects) {
    const original = match[2];
    const converted = convertTemplate(original, entityId);
    if (converted !== original) {
      changes.push(`${filePath}: converted template function: "${original.slice(0, 40)}..."`);
      newContent = newContent.replace(
        match[0],
        `function template() { return \`${converted}\`; }`,
      );
    }
  }

  return { content: newContent, changes };
}

/** Process all files */
export function processTemplates(opts: TemplateOptions, entityId?: string): FileChange[] {
  const changes: FileChange[] = [];
  const id = entityId ?? opts.filePaths[0] ?? 'unknown';

  for (const file of opts.filePaths) {
    let content: string;
    try {
      content = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }

    const { content: newContent, changes: fileChanges } = processTemplateFile(content, file, id);
    if (fileChanges.length > 0) {
      changes.push({ path: file, action: 'modify', diff: newContent });
      changes.push({ path: file, action: 'skip', reason: fileChanges.join('; ') });
    }
  }

  return changes;
}
