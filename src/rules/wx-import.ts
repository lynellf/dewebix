/**
 * WX-IMPORT — detects Webix entry points in source files.
 *
 * Detects:
 * - `import … from 'webix'`  (ESM named/default import)
 * - `import webix from 'webix'` (ESM default import)
 * - `require('webix')`         (CommonJS)
 * - `window.webix`            (global reference without import)
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { ImportDeclaration, CallExpression } from '@babel/types';

const WINDOW_WEBIX_RE = /window\.webix\b/g;

// ─── Visitor ─────────────────────────────────────────────────────────────────

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  const source = file.source ?? ctx.source;
  if (!source) return [];

  const findings: Finding[] = [];

  if (ctx.ast) {
    traverse.default(ctx.ast, {
      ImportDeclaration(path) {
        const node = path.node as ImportDeclaration;
        if (node.source.value === 'webix') {
          const spec =
            node.specifiers.find((s) => s.type === 'ImportDefaultSpecifier') ??
            node.specifiers.find((s) => s.type === 'ImportSpecifier');
          const specifierName = spec
            ? ((spec as { local: { name: string } }).local.name)
            : 'default';

          findings.push(
            emitFinding({
              rule: 'WX-IMPORT',
              filePath: file.filePath,
              astPath: buildAstPath(path),
              entityId: specifierName,
              spanStart: node.start ?? 0,
              spanEnd: node.end ?? 0,
              source,
              confidence: 'high',
              risk: 0,
              suggestedAction: 'Replace with React component equivalent.',
              data: {
                entryStyle: 'module',
                specifier: specifierName,
              },
            }),
          );
        }
      },

      CallExpression(path) {
        const node = path.node as CallExpression;
        const callee = node.callee;

        if (
          callee.type === 'Identifier' &&
          callee.name === 'require' &&
          node.arguments.length === 1 &&
          node.arguments[0].type === 'StringLiteral' &&
          (node.arguments[0] as { value: string }).value === 'webix'
        ) {
          findings.push(
            emitFinding({
              rule: 'WX-IMPORT',
              filePath: file.filePath,
              astPath: buildAstPath(path),
              entityId: 'webix',
              spanStart: node.start ?? 0,
              spanEnd: node.end ?? 0,
              source,
              confidence: 'high',
              risk: 0,
              suggestedAction: 'Replace with React component equivalent.',
              data: { entryStyle: 'commonjs' },
            }),
          );
        }
      },
    });
  }

  WINDOW_WEBIX_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WINDOW_WEBIX_RE.exec(source)) !== null) {
    findings.push(
      emitFinding({
        rule: 'WX-IMPORT',
        filePath: file.filePath,
        astPath: ['Program', 'body'],
        entityId: 'webix',
        spanStart: match.index,
        spanEnd: match.index + match[0].length,
        source,
        confidence: 'low',
        risk: 0,
        suggestedAction: 'Verify library and replace with React equivalent.',
        data: { entryStyle: 'global' },
      }),
    );
  }

  return findings;
}

/**
 * Build a stable AST path from the root to a given node.
 * Uses numeric indices for array elements (so same-named elements
 * at different positions get different paths).
 */
function buildAstPath(path: traverse.NodePath): (string | number)[] {
  const parts: (string | number)[] = [];
  let current: traverse.NodePath | null = path;
  while (current.parentPath) {
    const key = typeof current.key === 'number'
      ? current.key
      : (current.listKey ?? current.key);
    if (key != null) parts.unshift(key);
    current = current.parentPath;
  }
  return parts;
}

// ─── Rule export ──────────────────────────────────────────────────────────────

export const WX_IMPORT: Rule = {
  id: 'WX-IMPORT',
  description: 'Webix entry-point import or require.',
  version: '1.0.0',
  kind: 'import',
  milestone: 'M1',
  dependencies: [],
  visitor: scan,
};
