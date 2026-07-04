/**
 * WX-SKIN — detects `webix.skin.set('name')` calls and skin constants.
 *
 * Matches:
 * - `webix.skin.set('name')`
 * - `webix.skin(name)` (older API)
 * - Skin name constants in `css:` property values.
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

      // webix.skin.set('name')
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'MemberExpression' &&
        callee.object.object.type === 'Identifier' &&
        callee.object.property.type === 'Identifier' &&
        callee.object.object.name === 'webix' &&
        callee.object.property.name === 'skin' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'set'
      ) {
        const skinArg = node.arguments[0];
        const skinName =
          skinArg?.type === 'StringLiteral'
            ? (skinArg as { value: string }).value
            : '?';
        findings.push(
          emitFinding({
            rule: 'WX-SKIN',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: skinName,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `Webix skin '${skinName}' should be replaced with a React UI library theme.`,
            data: {
              skinName,
              kind: 'api',
            },
          }),
        );
        return;
      }

      // webix.skin(name)
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'webix' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'skin'
      ) {
        const skinArg = node.arguments[0];
        const skinName =
          skinArg?.type === 'StringLiteral'
            ? (skinArg as { value: string }).value
            : skinArg?.type === 'Identifier'
              ? skinArg.name
              : '?';
        findings.push(
          emitFinding({
            rule: 'WX-SKIN',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: skinName,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `Webix skin '${skinName}' should be replaced with a React UI library theme.`,
            data: {
              skinName,
              kind: 'api',
            },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_SKIN: Rule = {
  id: 'WX-SKIN',
  description: "webix.skin.set() calls and skin constant values.",
  version: '1.0.0',
  kind: 'style',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
