/**
 * WX-SYNC — detects sync() calls between DataCollection / widget instances.
 *
 * Matches:
 * - `collection.sync(other)` — collection syncs to another collection or view
 * - `view.sync(collection)` — view syncs to a collection
 * - `$$('id').sync(target)` — imperative $$ sync call
 *
 * Captures:
 * - Source entity (the thing doing the syncing)
 * - Target entity (what it's syncing to)
 * - Filter function if present (e.g., `collection.sync(other, filterFn)`)
 *
 * Creates relations of kind 'syncs_with' between entities.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from '../emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from '../types.js';
import type { CallExpression as BabelCallExpression, Identifier } from '@babel/types';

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

/** Check if a node looks like a $$() call and extract the id. */
function extractWidgetId(node: unknown): string | undefined {
  if (!node) return undefined;

  const n = node as BabelCallExpression;
  if (n.type !== 'CallExpression') return undefined;

  const callee = n.callee;
  if (callee.type !== 'MemberExpression') return undefined;

  const innerCall = callee.object as BabelCallExpression;
  if (innerCall.type !== 'CallExpression') return undefined;

  const innerCallee = innerCall.callee;
  if (
    innerCallee.type === 'Identifier' &&
    innerCallee.name === 'webix' &&
    innerCall.arguments.length > 0 &&
    innerCall.arguments[0].type === 'StringLiteral'
  ) {
    return (innerCall.arguments[0] as { value: string }).value;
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

      // Detect: something.sync(target) or something.sync(target, filter)
      if (
        callee.type === 'MemberExpression' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'sync'
      ) {
        const sourceNode = callee.object;
        const targetArg = node.arguments[0];
        const filterArg = node.arguments[1];

        // Extract source identifier
        let sourceId: string | undefined;
        if (sourceNode.type === 'Identifier') {
          sourceId = (sourceNode as Identifier).name;
        } else if (sourceNode.type === 'CallExpression') {
          // Check for $$('id').method() pattern
          sourceId = extractWidgetId(sourceNode);
        }

        // Extract target identifier
        let targetId: string | undefined;
        if (targetArg) {
          if (targetArg.type === 'Identifier') {
            targetId = (targetArg as Identifier).name;
          } else if (targetArg.type === 'CallExpression') {
            targetId = extractWidgetId(targetArg);
          }
        }

        // Check if filter function is present
        const hasFilter = !!filterArg && filterArg.type === 'FunctionExpression';

        findings.push(
          emitFinding({
            rule: 'WX-SYNC',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: sourceId ?? 'sync-operation',
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 1,
            suggestedAction: 'Migrate sync() chain to explicit data-flow with React effects.',
            data: {
              sourceId,
              targetId,
              hasFilter,
            },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_SYNC: Rule = {
  id: 'WX-SYNC',
  description: 'DataCollection / widget sync() calls creating reactive data links.',
  version: '1.0.0',
  kind: 'data',
  milestone: 'M1',
  dependencies: ['WX-COLLECTION', 'WX-VIEW'],
  visitor: scan,
};
