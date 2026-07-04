/**
 * WX-ID-DEF — detects `id:` in Webix view config objects.
 *
 * Matches `id: "someId"` (or `id: 'someId'`) where `id` appears inside an
 * object expression that is an argument to `webix.ui()` or is nested inside
 * a view config (detected by being inside an ObjectExpression whose parent
 * chain contains at least one `view:` property).
 *
 * This rule is the counterpart to WX-ID-REF (`$$("x")`). Together they enable
 * M2's blast-radius analysis: WX-ID-DEF seeds the ID namespace, and WX-ID-REF
 * references it.
 *
 * ## Scope guard
 *
 * To avoid false positives on plain JS objects, this rule only fires when:
 * 1. The `id:` property is inside an object that is a descendant of a
 *    `webix.ui()` call argument, OR
 * 2. The `id:` property is inside an object that is a descendant of a
 *    `view: "…"` property (i.e., inside a known Webix config).
 *
 * Objects that are clearly React/other-library configs are ignored.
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

  // Note: 'ObjectProperty|Property' union is not needed — Babel visits
  // each object property once; the union would cause duplicate matches.
  traverse.default(ctx.ast, {
    ObjectProperty(path: traverse.NodePath) {
      const prop = path.node as ObjectProperty;
      if (
        prop.computed ||
        prop.key.type !== 'Identifier' ||
        prop.key.name !== 'id' ||
        prop.value.type !== 'StringLiteral'
      ) {
        return;
      }

      const idValue = (prop.value as StringLiteral).value;
      const objExpr = path.parent;
      if (objExpr?.type !== 'ObjectExpression') return;

      // Determine if this object is inside a Webix config context.
      const webixContext = findWebixContext(path);
      if (!webixContext) return; // Not in a webix.ui() / view: context.

      // Extract the view type if inside a view: property.
      const viewType = extractViewType(path);

      findings.push(
        emitFinding({
          rule: 'WX-ID-DEF',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId: idValue,
          spanStart: prop.start ?? 0,
          spanEnd: prop.end ?? 0,
          source,
          confidence: webixContext === 'ui-root' ? 'high' : 'medium',
          risk: 0,
          suggestedAction: `Widget id '${idValue}' must be unique in React migration.`,
          data: {
            webixContext, // 'ui-root' | 'view' | 'collection'
            viewType: viewType ?? undefined,
          },
        }),
      );
    },
  });

  return findings;
}

/**
 * Walk up the AST to find whether this `id:` is inside a Webix context.
 * Returns the type of context, or `null` if not in a Webix config.
 *
 * Priority: 'ui-root' > 'collection' > 'view'
 * (A widget inside webix.ui() is the top-level, not just a nested view.)
 */
function findWebixContext(
  path: traverse.NodePath,
): 'ui-root' | 'view' | 'collection' | null {
  // Walk up from the id: property, tracking the highest-priority context.
  // Check for ui-root and collection first (they override view context).
  let current: traverse.NodePath<Node> | null = path;

  while (current) {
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
        return 'ui-root'; // Highest priority
      }
    }

    // Check for `new webix.DataCollection()` / `new webix.TreeCollection()`.
    if (node.type === 'NewExpression') {
      const callee = node.callee;
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.property.type === 'Identifier' &&
        /^(DataCollection|TreeCollection)$/.test(callee.property.name)
      ) {
        return 'collection';
      }
    }

    current = current.parentPath;
  }

  // No ui-root or collection found. Check if inside a view: property.
  let checkNode: traverse.NodePath<Node> | null = path.parentPath;
  while (checkNode) {
    const node = checkNode.node;
    if (node.type === 'ObjectExpression') {
      const viewProp = (node.properties as Node[]).find(
        (p): p is ObjectProperty =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === 'view' &&
          p.value.type === 'StringLiteral',
      );
      // Only return 'view' if the view property is NOT the current path node
      // (i.e., it's an ancestor view property, not the property itself).
      if (viewProp && viewProp !== path.node) {
        return 'view';
      }
    }
    checkNode = checkNode.parentPath;
  }

  return null;
}

/** Extract the view type string from the nearest enclosing view: property. */
function extractViewType(path: traverse.NodePath): string | null {
  let current: traverse.NodePath<Node> | null = path;
  while (current) {
    const node = current.node;
    if (node.type === 'ObjectExpression') {
      const viewProp = (node.properties as Node[]).find(
        (p): p is ObjectProperty =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === 'view' &&
          p.value.type === 'StringLiteral',
      );
      if (viewProp) {
        return ((viewProp as ObjectProperty).value as StringLiteral).value;
      }
    }
    current = current.parentPath;
  }
  return null;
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

export const WX_ID_DEF: Rule = {
  id: 'WX-ID-DEF',
  description: 'Widget `id:` definition inside a Webix config.',
  version: '1.0.0',
  kind: 'id',
  milestone: 'M1',
  dependencies: [],
  visitor: scan,
};
