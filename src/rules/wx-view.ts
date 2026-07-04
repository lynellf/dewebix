/**
 * WX-VIEW — detects every `view: "<type>"` property in Webix config objects.
 *
 * This rule traverses the full AST and finds all `view:` properties whose
 * value is a string literal, but ONLY when inside a Webix context:
 * - Inside a `webix.ui()` call argument, OR
 * - Inside another `view:` property (nested view in a layout)
 *
 * It captures:
 * - view type (the string value)
 * - config keys used alongside the view type
 * - parent chain (deferred to M2; M1 records a structural path)
 * - id if present in the same object
 */

import * as traverse from '@babel/traverse';

import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { Node, ObjectProperty, StringLiteral } from '@babel/types';

// ─── Visitor ─────────────────────────────────────────────────────────────────

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';

  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    ObjectProperty(path) {
      const prop = path.node as ObjectProperty;
      // Must be `view: "…"` (not a computed key).
      if (
        !prop.computed &&
        prop.key.type === 'Identifier' &&
        prop.key.name === 'view' &&
        prop.value.type === 'StringLiteral'
      ) {
        // Only fire inside Webix contexts (webix.ui() call or nested view).
        if (!isInWebixContext(path)) return;

        const viewType = (prop.value as { type: 'StringLiteral'; value: string }).value;
        const obj = path.parent;
        if (obj?.type !== 'ObjectExpression') return;

        // Collect sibling keys in the same object (for data extraction).
        const siblingKeys = (obj.properties as Node[])
          .filter((p): p is ObjectProperty => p.type === 'ObjectProperty' && !p.computed)
          .map((p) => {
            if (p.key.type === 'Identifier') return p.key.name;
            if (p.key.type === 'StringLiteral') return (p.key as { type: 'StringLiteral'; value: string }).value;
            return null;
          })
          .filter(Boolean) as string[];

        // Extract id from sibling `id:` property.
        const idProp = obj.properties.find(
          (p): p is ObjectProperty =>
            p.type === 'ObjectProperty' &&
            !p.computed &&
            p.key.type === 'Identifier' &&
            p.key.name === 'id' &&
            p.value.type === 'StringLiteral',
        );
        const entityId = idProp
          ? ((idProp.value as StringLiteral).value)
          : `view:${viewType}`;

        findings.push(
          emitFinding({
            rule: 'WX-VIEW',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId,
            spanStart: prop.start ?? 0,
            spanEnd: prop.end ?? (prop.value.end ?? 0),
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `Review webix ${viewType} widget for React migration.`,
            data: {
              viewType,
              configKeys: siblingKeys,
              hasId: Boolean(idProp),
            },
          }),
        );
      }
    },
  });

  return findings;
}

/**
 * Check if this `view:` property is inside a Webix context.
 * Returns true if inside `webix.ui()` or inside another `view:` property.
 */
function isInWebixContext(path: traverse.NodePath): boolean {
  let current: traverse.NodePath | null = path.parentPath;

  while (current?.node) {
    const node = current.node;

    // Check for webix.ui() call argument.
    if (node.type === 'CallExpression') {
      const callee = node.callee;
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'ui'
      ) {
        return true;
      }
    }

    // Check for DataCollection / TreeCollection.
    if (node.type === 'NewExpression') {
      const callee = node.callee;
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.property.type === 'Identifier' &&
        /^(DataCollection|TreeCollection)$/.test(callee.property.name)
      ) {
        return true;
      }
    }

    // Check for nested view: property in an ancestor ObjectExpression.
    // Only count if the view: property is a DIFFERENT node (not the current path).
    if (node.type === 'ObjectExpression') {
      const viewProp = (node.properties as Node[]).find(
        (p): p is ObjectProperty =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === 'view' &&
          p.value.type === 'StringLiteral',
      );
      if (viewProp && viewProp !== path.node) return true;
    }

    current = current.parentPath;
  }

  return false;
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

// ─── Registration ────────────────────────────────────────────────────────────

export const WX_VIEW: Rule = {
  id: 'WX-VIEW',
  description: 'Every `view: "<type>"` occurrence in Webix config objects.',
  version: '1.0.0',
  kind: 'view',
  milestone: 'M1',
  dependencies: [],
  visitor: scan,
};
