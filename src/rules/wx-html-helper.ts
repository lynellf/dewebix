/**
 * WX-HTML-HELPER — detects `webix.html.*` helper function usage.
 *
 * Matches calls like:
 * - `webix.html.add(el, css, pos)`
 * - `webix.html.remove(el)`
 * - `webix.html.getText(node)`
 * - `webix.html.getSize(node)`, `webix.html.setSize(node, w, h)`
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression } from '@babel/types';

function buildAstPath(path: traverse.NodePath): (string | number)[] {
  const parts: (string | number)[] = [];
  let current: traverse.NodePath | null = path;
  while (current.parentPath) {
    const key =
      typeof current.key === 'number'
        ? current.key
        : current.listKey ?? current.key;
    if (key != null) parts.unshift(key);
    current = current.parentPath;
  }
  return parts;
}

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    CallExpression(path) {
      const node = path.node as CallExpression;
      const callee = node.callee;

      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'MemberExpression' &&
        callee.object.object.type === 'Identifier' &&
        callee.object.property.type === 'Identifier' &&
        callee.object.object.name === 'webix' &&
        callee.object.property.name === 'html' &&
        callee.property.type === 'Identifier'
      ) {
        const method = callee.property.name;
        const args = node.arguments.map((a) => {
          if (a.type === 'StringLiteral') return (a as { value: string }).value;
          if (a.type === 'Identifier') return a.name;
          return '?';
        });

        findings.push(
          emitFinding({
            rule: 'WX-HTML-HELPER',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `webix.html.${method}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `webix.html.${method}() should be replaced with DOM APIs or a utility library.`,
            data: { method, args },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_HTML_HELPER: Rule = {
  id: 'WX-HTML-HELPER',
  description: 'webix.html.* helper function usage.',
  version: '1.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
