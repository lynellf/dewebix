/**
 * WX-BIND — detects bind() calls for cross-widget form-data binding.
 *
 * Matches:
 * - `form.bind(dtable)` — form binds to a data table (master/slave)
 * - `$$('formId').bind($$('gridId'))` — imperative $$ bind call
 * - `widget.$bind(target)` — explicit $bind property usage
 *
 * Captures:
 * - Master entity (the thing being bound from, typically a form)
 * - Slave entity (the thing receiving data, typically a data view)
 * - Whether it's a uni-directional or bi-directional binding
 *
 * Creates relations of kind 'binds' between entities.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from '../emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from '../types.js';
import type { CallExpression as BabelCallExpression, Identifier, ObjectProperty } from '@babel/types';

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

      // Detect: something.bind(target) or something.bind(target, filter)
      if (
        callee.type === 'MemberExpression' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'bind'
      ) {
        const masterNode = callee.object;
        const targetArg = node.arguments[0];

        // Extract master identifier
        let masterId: string | undefined;
        if (masterNode.type === 'Identifier') {
          masterId = (masterNode as Identifier).name;
        } else if (masterNode.type === 'CallExpression') {
          masterId = extractWidgetId(masterNode);
        } else if (masterNode.type === 'MemberExpression') {
          // Check for widget.$bind pattern
          if (
            masterNode.object.type === 'Identifier' &&
            masterNode.property.type === 'Identifier' &&
            masterNode.property.name === '$bind'
          ) {
            masterId = (masterNode.object as Identifier).name;
          }
        }

        // Extract slave (target) identifier
        let slaveId: string | undefined;
        if (targetArg) {
          if (targetArg.type === 'Identifier') {
            slaveId = (targetArg as Identifier).name;
          } else if (targetArg.type === 'CallExpression') {
            slaveId = extractWidgetId(targetArg);
          }
        }

        findings.push(
          emitFinding({
            rule: 'WX-BIND',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: masterId ?? 'bind-operation',
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 1,
            suggestedAction: 'Migrate bind() to controlled component state with explicit update effects.',
            data: {
              masterId,
              slaveId,
            },
          }),
        );
      }

      // Detect: $bind property access (e.g., widget.$bind = true or widget.$bind(target))
      if (
        callee.type === 'MemberExpression' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === '$bind'
      ) {
        const masterNode = callee.object;

        let masterId: string | undefined;
        if (masterNode.type === 'Identifier') {
          masterId = (masterNode as Identifier).name;
        } else if (masterNode.type === 'CallExpression') {
          masterId = extractWidgetId(masterNode);
        }

        const targetArg = node.arguments[0];
        let slaveId: string | undefined;
        if (targetArg?.type === 'Identifier') {
          slaveId = (targetArg as Identifier).name;
        } else if (targetArg?.type === 'CallExpression') {
          slaveId = extractWidgetId(targetArg);
        }

        findings.push(
          emitFinding({
            rule: 'WX-BIND',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: masterId ?? '$bind-property',
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'medium',
            risk: 1,
            suggestedAction: 'Migrate $bind property to explicit state synchronization.',
            data: {
              masterId,
              slaveId,
              propertyAccess: true,
            },
          }),
        );
      }
    },

    // Also detect $bind as object property (e.g., { $bind: target })
    ObjectProperty(path) {
      const prop = path.node as ObjectProperty;
      if (
        prop.key.type === 'Identifier' &&
        prop.key.name === '$bind' &&
        prop.value.type === 'Identifier'
      ) {
        const parent = path.parent;
        let parentId: string | undefined;

        if (parent?.type === 'ObjectExpression') {
          const grandparent = path.parentPath?.parent;
          if (grandparent?.type === 'VariableDeclarator' && grandparent.id.type === 'Identifier') {
            parentId = (grandparent.id as Identifier).name;
          }
        }

        findings.push(
          emitFinding({
            rule: 'WX-BIND',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: parentId ?? '$bind-property',
            spanStart: prop.start ?? 0,
            spanEnd: prop.end ?? 0,
            source,
            confidence: 'medium',
            risk: 1,
            suggestedAction: 'Migrate $bind property to explicit state synchronization.',
            data: {
              parentId,
              slaveId: (prop.value as Identifier).name,
              inConfig: true,
            },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_BIND: Rule = {
  id: 'WX-BIND',
  description: 'Cross-widget bind() calls and $bind property usage for form-data binding.',
  version: '1.0.0',
  kind: 'data',
  milestone: 'M1',
  dependencies: ['WX-ID-REF'],
  visitor: scan,
};
