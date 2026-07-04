/**
 * WX-TEMPLATE — detects Webix template strings in view configs.
 *
 * Matches `{ template: '<string with {#field#} placeholders>' }` and
 * `{ template: function(obj) { return … } }` patterns inside view configs.
 *
 * Extracts `{#field#}` placeholder names and emits one finding per template.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { ObjectProperty } from '@babel/types';

// Matches {#name#} placeholders inside template strings.
const TEMPLATE_FIELD_RE = /\{#([^#]+)#\}/g;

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
      if (prop.key.type !== 'Identifier' || prop.key.name !== 'template') return;

      const value = prop.value;

      if (value.type === 'StringLiteral') {
        const strVal = (value as { value: string }).value;
        const fields = extractTemplateFields(strVal);

        if (fields.length > 0) {
          findings.push(
            emitFinding({
              rule: 'WX-TEMPLATE',
              filePath: file.filePath,
              astPath: buildAstPath(path),
              entityId: strVal.slice(0, 50),
              spanStart: value.start ?? 0,
              spanEnd: value.end ?? 0,
              source,
              confidence: 'high',
              risk: 0,
              suggestedAction: `Template with ${fields.length} field(s) should be migrated to a React render function.`,
              data: {
                templateBody: strVal,
                fields,
              },
            }),
          );
        }
      }

      if (value.type === 'FunctionExpression' || value.type === 'ArrowFunctionExpression') {
        // Function-based template — flag it.
        findings.push(
          emitFinding({
            rule: 'WX-TEMPLATE',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: 'fn-template',
            spanStart: value.start ?? 0,
            spanEnd: value.end ?? 0,
            source,
            confidence: 'medium',
            risk: 0,
            suggestedAction: 'Function-based template should be migrated to a React render function.',
            data: {
              templateBody: null,
              fields: [],
              isFunction: true,
            },
          }),
        );
      }
    },
  });

  return findings;
}

function extractTemplateFields(template: string): string[] {
  const fields: string[] = [];
  TEMPLATE_FIELD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TEMPLATE_FIELD_RE.exec(template)) !== null) {
    fields.push(match[1]);
  }
  return fields;
}

export const WX_TEMPLATE: Rule = {
  id: 'WX-TEMPLATE',
  description: 'Webix template strings with {#field#} placeholders.',
  version: '1.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: scan,
};
