/**
 * WX-MISC-GLOBAL — catches miscellaneous global webix.* API calls.
 *
 * Catch-all for APIs not covered by other rules:
 * - `webix.plugin(...)`
 * - `webix.ready(...)`
 * - `webix.confirm(...)`
 * - `webix.alert(...)`
 * - `webix.message(...)` / `webix.message.*`
 * - `webix.ui(...)` direct calls (outside of the React wrapper pattern)
 * - `webix.extend(...)`
 * - `webix.copy(...)` / `webix.clone(...)`
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression } from '@babel/types';

const MISC_METHODS = new Set([
  'plugin',
  'ready',
  'confirm',
  'alert',
  'message',
  'extend',
  'copy',
  'clone',
  'define',
]);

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

      // webix.<method>(...)
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'webix' &&
        callee.property.type === 'Identifier' &&
        MISC_METHODS.has(callee.property.name)
      ) {
        const method = callee.property.name;
        findings.push(
          emitFinding({
            rule: 'WX-MISC-GLOBAL',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `webix.${method}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `webix.${method}() requires migration to React equivalents.`,
            data: { method },
          }),
        );
      }

      // webix.message.<method>(...)
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'MemberExpression' &&
        callee.object.object.type === 'Identifier' &&
        callee.object.property.type === 'Identifier' &&
        callee.object.object.name === 'webix' &&
        callee.object.property.name === 'message' &&
        callee.property.type === 'Identifier'
      ) {
        const method = callee.property.name;
        findings.push(
          emitFinding({
            rule: 'WX-MISC-GLOBAL',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `webix.message.${method}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `webix.message.${method}() should be replaced with a React toast/notification library.`,
            data: { method: `message.${method}` },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_MISC_GLOBAL: Rule = {
  id: 'WX-MISC-GLOBAL',
  description: 'Miscellaneous global webix.* API calls.',
  version: '1.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
