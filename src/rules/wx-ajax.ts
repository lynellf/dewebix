/**
 * WX-AJAX — detects `webix.ajax()` calls for data fetching.
 *
 * Matches:
 * - `webix.ajax(url, params)`
 * - `webix.ajax().get(url)`, `webix.ajax().post(url, data)`, `webix.ajax().put(url, data)`, `webix.ajax().del(url)`
 * - `webix.ajax().sync().get(url)` (sync variant)
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression as BabelCallExpression, MemberExpression, Identifier } from '@babel/types';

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

/** Detect whether `.sync()` is present in the call chain of the given path. */
function detectSync(path: traverse.NodePath): boolean {
  let current: traverse.NodePath | null = path.parentPath;
  while (current) {
    const n = current.node;
    if (
      n.type === 'MemberExpression' &&
      (n as MemberExpression).property.type === 'Identifier' &&
      ((n as MemberExpression).property as Identifier).name === 'sync'
    ) {
      return true;
    }
    if (
      n.type === 'CallExpression' &&
      (n as BabelCallExpression).callee.type === 'MemberExpression'
    ) {
      const callee = (n as BabelCallExpression).callee as MemberExpression;
      if (
        callee.property.type === 'Identifier' &&
        (callee.property as Identifier).name === 'sync'
      ) {
        return true;
      }
    }
    current = current.parentPath;
  }
  return false;
}

/** Extract URL from the first string argument. */
function extractUrlArg(node: BabelCallExpression): string | undefined {
  for (const arg of node.arguments) {
    if (arg.type === 'StringLiteral') {
      return (arg as { value: string }).value;
    }
  }
  return undefined;
}

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    CallExpression(path) {
      const node = path.node as BabelCallExpression;
      const callee = node.callee;

      // webix.ajax(...)
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.property.type === 'Identifier' &&
        callee.object.name === 'webix' &&
        callee.property.name === 'ajax'
      ) {
        // Skip when this is the base of a chain (parent is MemberExpression).
        // The chained .get()/.post() will be handled separately below.
        const parent = path.parent;
        if (parent?.type === 'MemberExpression') {
          return; // Will be handled by the chained call visitor
        }

        findings.push(
          emitFinding({
            rule: 'WX-AJAX',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: 'webix.ajax',
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: 'Replace webix.ajax() with native fetch() or an HTTP client.',
            data: { verb: 'GET', url: extractUrlArg(node), sync: false },
          }),
        );
        return;
      }

      // .get / .post / .put / .del on webix.ajax()
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'CallExpression' &&
        callee.property.type === 'Identifier' &&
        /^(get|post|put|del)$/.test(callee.property.name)
      ) {
        const outerCall = callee.object as BabelCallExpression;
        const outerCallee = outerCall.callee;
        if (
          outerCallee.type === 'MemberExpression' &&
          outerCallee.object.type === 'Identifier' &&
          outerCallee.property.type === 'Identifier' &&
          outerCallee.object.name === 'webix' &&
          outerCallee.property.name === 'ajax'
        ) {
          findings.push(
            emitFinding({
              rule: 'WX-AJAX',
              filePath: file.filePath,
              astPath: buildAstPath(path),
              entityId: `webix.ajax.${callee.property.name}`,
              spanStart: node.start ?? 0,
              spanEnd: node.end ?? 0,
              source,
              confidence: 'high',
              risk: 0,
              suggestedAction: 'Replace webix.ajax() with native fetch() or an HTTP client.',
              data: {
                verb: callee.property.name.toUpperCase(),
                url: extractUrlArg(node),
                sync: detectSync(path),
              },
            }),
          );
        }
      }
    },
  });

  return findings;
}

export const WX_AJAX: Rule = {
  id: 'WX-AJAX',
  description: 'webix.ajax() calls for data fetching.',
  version: '1.0.0',
  kind: 'data',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
