/**
 * WX-COLLECTION — detects `webix.DataCollection` and `webix.TreeCollection`.
 *
 * Matches:
 * - `new webix.DataCollection({ … })`
 * - `new webix.TreeCollection({ … })`
 *
 * Captures:
 * - Collection type (`datacollection` | `treecollection`)
 * - Variable / id name if assigned: `const orders = new webix.DataCollection(…)`
 * - Initial `url` / `proxy` from the config object
 * - Consumers (deferred to M2; M1 records the collection definition only)
 */

import * as traverse from '@babel/traverse';

import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { Node, NewExpression, ObjectExpression, ObjectProperty, Identifier, StringLiteral } from '@babel/types';

type CollectionKind = 'datacollection' | 'treecollection';

// ─── Visitor ─────────────────────────────────────────────────────────────────

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    NewExpression(path) {
      const node = path.node as NewExpression;
      const callee = node.callee;

      if (callee.type !== 'MemberExpression') return;
      if (callee.object.type !== 'Identifier') return;
      if (callee.object.name !== 'webix') return;
      if (callee.property.type !== 'Identifier') return;

      const className = callee.property.name;
      if (className !== 'DataCollection' && className !== 'TreeCollection') return;

      const kind: CollectionKind =
        className === 'DataCollection' ? 'datacollection' : 'treecollection';

      // Extract variable name from assignment.
      const varName = extractVarName(path);
      const entityId = varName ?? `collection:${kind}`;

      // Extract url/proxy from the config object.
      const configObj = node.arguments[0];
      const url = extractStringProp(configObj, 'url');
      const proxy = extractStringProp(configObj, 'proxy');

      findings.push(
        emitFinding({
          rule: 'WX-COLLECTION',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId,
          spanStart: node.start ?? 0,
          spanEnd: node.end ?? 0,
          source,
          confidence: 'high',
          risk: 0,
          suggestedAction: `Migrate ${kind} to React state or a data-fetching hook.`,
          data: {
            kind,
            variableName: varName,
            url,
            proxy,
          },
        }),
      );
    },
  });

  return findings;
}

function extractVarName(path: traverse.NodePath): string | null {
  const parent = path.parent;
  if (parent && parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
    return (parent.id as Identifier).name;
  }
  return null;
}

function extractStringProp(
  arg: unknown,
  key: string,
): string | null {
  if (!arg || (arg as Node).type !== 'ObjectExpression') return null;
  const props = (arg as ObjectExpression).properties as ObjectProperty[];
  const prop = props.find(
    (p): p is ObjectProperty =>
      p.type === 'ObjectProperty' &&
      !p.computed &&
      p.key.type === 'Identifier' &&
      p.key.name === key &&
      p.value.type === 'StringLiteral',
  );
  if (!prop) return null;
  return (prop.value as StringLiteral).value;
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

// ─── Rule export ─────────────────────────────────────────────────────────────

export const WX_COLLECTION: Rule = {
  id: 'WX-COLLECTION',
  description: 'webix.DataCollection or webix.TreeCollection instantiation.',
  version: '1.0.0',
  kind: 'collection',
  milestone: 'M1',
  dependencies: [],
  visitor: scan,
};
