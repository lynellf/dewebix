/**
 * WX-CSS-PROP — detects webix-specific `css:` property values.
 *
 * Matches `css: 'webix_*'` or `css: { ... }` inside view config objects.
 * Built-in webix skin constants start with `webix_` (e.g. `webix_dark`,
 * `webix_contrast`, `webix_telerik`).  Custom skin names are also flagged.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { ObjectProperty } from '@babel/types';

// Matches webix skin constant prefixes.
const WEBIX_CSS_RE = /\bwebix_[a-z_]+\b/gi;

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
      if (prop.key.type !== 'Identifier' || prop.key.name !== 'css') return;

      const value = prop.value;

      if (value.type === 'StringLiteral') {
        const strVal = (value as { value: string }).value;
        WEBIX_CSS_RE.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = WEBIX_CSS_RE.exec(strVal)) !== null) {
          findings.push(
            emitFinding({
              rule: 'WX-CSS-PROP',
              filePath: file.filePath,
              astPath: buildAstPath(path),
              entityId: match[0],
              spanStart: (value.start ?? 0) + 1 + match.index,
              spanEnd: (value.start ?? 0) + 1 + match.index + match[0].length,
              source,
              confidence: 'high',
              risk: 0,
              suggestedAction: `Webix skin '${match[0]}' should be replaced with CSS modules or styled-components.`,
              data: {
                skinName: match[0],
                context: 'inline',
              },
            }),
          );
        }
      }

      if (value.type === 'ObjectExpression') {
        // Object-form css — flag the whole block.
        findings.push(
          emitFinding({
            rule: 'WX-CSS-PROP',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: 'css-object',
            spanStart: value.start ?? 0,
            spanEnd: value.end ?? 0,
            source,
            confidence: 'medium',
            risk: 0,
            suggestedAction: 'Webix CSS object should be migrated to a CSS class or style prop.',
            data: {
              skinName: null,
              context: 'config',
            },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_CSS_PROP: Rule = {
  id: 'WX-CSS-PROP',
  description: 'Webix-specific css: property values.',
  version: '1.0.0',
  kind: 'style',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: scan,
};
