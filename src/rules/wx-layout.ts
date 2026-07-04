/**
 * WX-LAYOUT — detects Webix layout container widgets (`rows`, `cols`, `cells`, `body`).
 *
 * Matches `rows: [...]`, `cols: [...]`, `cells: [...]`, or `body:` inside
 * view config objects.  Each layout container emits one finding with:
 * - `layoutType`: which layout keyword was used
 * - `childCount`: number of immediate children
 * - `spanStart`/`spanEnd`: source span of the array/object value
 *
 * Recurses one level into the children to capture immediate child count.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { ObjectProperty } from '@babel/types';

type LayoutType = 'rows' | 'cols' | 'cells' | 'body';

const LAYOUT_KEYS: LayoutType[] = ['rows', 'cols', 'cells', 'body'];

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
    ObjectProperty(path) {
      const prop = path.node as ObjectProperty;
      if (prop.computed) return;
      if (prop.key.type !== 'Identifier') return;

      const keyName = prop.key.name as LayoutType;
      if (!LAYOUT_KEYS.includes(keyName)) return;

      const value = prop.value;

      if (value.type === 'ArrayExpression') {
        const childCount = value.elements.filter(
          (el) => el !== null && el !== undefined,
        ).length;
        findings.push(
          emitFinding({
            rule: 'WX-LAYOUT',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: keyName,
            spanStart: value.start ?? 0,
            spanEnd: value.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `Layout container '${keyName}' with ${childCount} child(ren) should be migrated to a CSS flex/grid container.`,
            data: {
              layoutType: keyName,
              childCount,
              spanStart: value.start ?? 0,
              spanEnd: value.end ?? 0,
            },
          }),
        );
      }

      if (value.type === 'ObjectExpression') {
        // body: { ... } — single child layout.
        const childCount = value.properties.filter(
          (p) => p.type !== 'SpreadElement',
        ).length;
        findings.push(
          emitFinding({
            rule: 'WX-LAYOUT',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: keyName,
            spanStart: value.start ?? 0,
            spanEnd: value.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `Layout container '${keyName}' should be migrated to a CSS flex/grid container.`,
            data: {
              layoutType: keyName,
              childCount,
              spanStart: value.start ?? 0,
              spanEnd: value.end ?? 0,
            },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_LAYOUT: Rule = {
  id: 'WX-LAYOUT',
  description: 'Layout container view structures (rows, cols, cells, body).',
  version: '1.0.0',
  kind: 'view',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: scan,
};
