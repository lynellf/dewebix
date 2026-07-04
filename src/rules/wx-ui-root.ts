/**
 * WX-UI-ROOT — detects top-level `webix.ui({…})` calls.
 *
 * Matches:
 * - `webix.ui({ … })`
 * - `webix.ui({ … }, container)`
 *
 * Mount style is classified as:
 * - `document-root`  — single-argument call (mounts to `document.body`)
 * - `container-ref`  — two-argument call where second is a container id/element
 * - `inside-wrapper` — deferred to M2 (detection requires wrapper analysis)
 *
 * Computed/dynamic configs trigger a `dynamic: true` flag with `confidence: 'low'`.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { Node, CallExpression } from '@babel/types';

// ─── Visitor ─────────────────────────────────────────────────────────────────

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const webixGlobals = ctx.webixGlobals ?? ['webix', '$$'];

  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    CallExpression(path) {
      const node = path.node as CallExpression;
      if (!isWebixUiCall(node, webixGlobals)) return;

      const callee = node.callee as Node;
      const isDynamic = !isStaticObjectArg(node);
      const args = node.arguments;

      // Mount style classification.
      let mountStyle: 'document-root' | 'container-ref' | 'inside-wrapper' = 'document-root';
      if (args.length >= 2) {
        const second = args[1];
        if (second.type === 'StringLiteral') {
          mountStyle = 'container-ref';
        } else if (second.type === 'Identifier') {
          mountStyle = 'container-ref'; // Variable holding a container ref.
        }
      }

      findings.push(
        emitFinding({
          rule: 'WX-UI-ROOT',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId: mountStyle,
          spanStart: callee.start ?? 0,
          spanEnd: node.end ?? source.length,
          source,
          confidence: isDynamic ? 'low' : 'high',
          risk: 0,
          suggestedAction: 'Replace webix.ui() with a React component root.',
          data: {
            dynamic: isDynamic,
            mountStyle,
            configObjectOffset: args[0]?.start ?? 0,
          },
        }),
      );
    },
  });

  return findings;
}

/**
 * Is this a `webix.ui(...)` call (or `$$` alias, e.g. `webix.ui` or just `ui` if configured)?
 */
function isWebixUiCall(node: CallExpression, webixGlobals: readonly string[]): boolean {
  const callee = node.callee;
  if (callee.type === 'MemberExpression') {
    const obj = callee.object;
    const prop = callee.property;
    if (
      obj.type === 'Identifier' &&
      webixGlobals.includes(obj.name) &&
      prop.type === 'Identifier' &&
      prop.name === 'ui'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Is the first argument a static object literal (not a variable or computed expression)?
 */
function isStaticObjectArg(node: CallExpression): boolean {
  return node.arguments[0]?.type === 'ObjectExpression';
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

export const WX_UI_ROOT: Rule = {
  id: 'WX-UI-ROOT',
  description: 'Top-level webix.ui() call (UI root mount point).',
  version: '1.0.0',
  kind: 'ui',
  milestone: 'M1',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
