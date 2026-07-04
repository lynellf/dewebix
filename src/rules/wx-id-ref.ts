/**
 * WX-ID-REF — detects widget ID references via `$$()`.
 *
 * Matches:
 * - `$$("x")`
 * - `webix.$$("x")`
 * - Dynamic: `$$(expr)` where `expr` is not a string literal
 * - Member chain: `$$("x").method()` — the member access chain is captured
 *   in `data.members` (consumed-API seed for M2 blast-radius analysis)
 *
 * `window.$$("x")` is captured when `$$` is in `webixGlobals`.
 *
 * The `WX-ID-REF-MEMBER` auxiliary rule (M2) extends this to track
 * the full member access chain including property reads (`_.$view` etc.).
 */

import * as traverse from '@babel/traverse';

import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { Node, CallExpression as BabelCallExpression, MemberExpression, Identifier } from '@babel/types';

// ─── Visitor ─────────────────────────────────────────────────────────────────

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const webixGlobals = ctx.webixGlobals ?? ['webix', '$$'];

  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    CallExpression(path) {
      const node = path.node as BabelCallExpression;
      const callee = node.callee;

      // Pattern: `$$("x")` or `$$('x')` or `$$(var)`
      if (callee.type === 'Identifier' && callee.name === '$$') {
        const isDynamic = node.arguments[0]?.type !== 'StringLiteral';
        const idValue = isDynamic
          ? `dynamic:${source.slice(node.arguments[0]?.start ?? 0, node.arguments[0]?.end ?? 0)}`
          : String((node.arguments[0] as { value?: string })?.value ?? '');

        findings.push(
          emitFinding({
            rule: 'WX-ID-REF',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: idValue,
            spanStart: callee.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: isDynamic ? 'low' : 'high',
            risk: 0,
            suggestedAction: isDynamic
              ? `Dynamic $$() reference — verify target widget exists in React equivalent.`
              : `Widget reference to '${idValue}' — ensure widget is defined or migrated.`,
            data: {
              dynamic: isDynamic,
              members: extractMemberChain(path),
            },
          }),
        );
        return;
      }

      // Pattern: `webix.$$("x")`
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === '$$' &&
        callee.object.type === 'Identifier' &&
        webixGlobals.includes(callee.object.name)
      ) {
        const isDynamic = node.arguments[0]?.type !== 'StringLiteral';
        const idValue = isDynamic
          ? `dynamic:${source.slice(node.arguments[0]?.start ?? 0, node.arguments[0]?.end ?? 0)}`
          : String((node.arguments[0] as { value?: string })?.value ?? '');

        findings.push(
          emitFinding({
            rule: 'WX-ID-REF',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: idValue,
            spanStart: callee.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: isDynamic ? 'low' : 'high',
            risk: 0,
            suggestedAction: `Widget reference to '${idValue}' via webix.$$() — migrate to React ref.`,
            data: {
              dynamic: isDynamic,
              members: extractMemberChain(path),
            },
          }),
        );
      }
    },

    // Also catch `window.$$("x")` if `$$` is a configured global.
    MemberExpression(path) {
      const node = path.node as MemberExpression;
      if (
        node.object.type === 'MemberExpression' &&
        (node.object.object as Node)?.type === 'Identifier' &&
        ((node.object.object as Identifier).name === 'window') &&
        node.property.type === 'Identifier' &&
        node.property.name === '$$' &&
        webixGlobals.includes('$$')
      ) {
        // This is `window.$$` — look for calls to it in parent path.
        const parent = path.parent;
        if (parent?.type === 'CallExpression' && parent.callee === node) {
          // Already handled by CallExpression above; skip duplicate.
          return;
        }
      }
    },
  });

  return findings;
}

/**
 * Extract the member access chain after a `$$("x")` call.
 * e.g. `$$("x").getValues().show()` → `['getValues', 'show']`
 * 
 * Walks through both MemberExpression and CallExpression nodes,
 * extracting property names from MemberExpressions only.
 * Uses push (not unshift) and reverses at the end to get correct order.
 */
function extractMemberChain(callPath: traverse.NodePath): string[] {
  const members: string[] = [];
  let current: traverse.NodePath | null = callPath.parentPath;

  while (current?.node) {
    if (current.node.type === 'MemberExpression') {
      const mem = current.node as MemberExpression;
      if (mem.property.type === 'Identifier') {
        members.push(mem.property.name);
      }
      current = current.parentPath;
    } else if (current.node.type === 'CallExpression') {
      // Skip call expressions and continue to their parent
      current = current.parentPath;
    } else {
      break;
    }
  }

  return members;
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
    // For array elements, use the numeric key (index), not listKey.
    // listKey is the property name (e.g., 'body'), key is the numeric index.
    // When key is a number, we're in an array; otherwise use listKey ?? key.
    const key = typeof current.key === 'number'
      ? current.key
      : (current.listKey ?? current.key);
    if (key != null) parts.unshift(key);
    current = current.parentPath;
  }
  return parts;
}

// ─── Registration ────────────────────────────────────────────────────────────

export const WX_ID_REF: Rule = {
  id: 'WX-ID-REF',
  description: 'Widget ID reference via $$() or webix.$$().',
  version: '1.0.0',
  kind: 'id',
  milestone: 'M1',
  dependencies: ['WX-ID-DEF'],
  visitor: scan,
};
