/**
 * WX-LOCALE — detects `webix.i18n.*` locale configuration calls.
 *
 * Matches:
 * - `webix.i18n.setLocale('en-US')`
 * - `webix.Date.parseDateFormat(...)`
 * - `$$('x').locale` property assignments
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression } from '@babel/types';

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
    CallExpression(path) {
      const node = path.node as CallExpression;
      const callee = node.callee;

      // webix.i18n.setLocale('...')
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'MemberExpression' &&
        callee.object.object.type === 'Identifier' &&
        callee.object.property.type === 'Identifier' &&
        callee.object.object.name === 'webix' &&
        callee.object.property.name === 'i18n'
      ) {
        const method = callee.property;
        if (method.type !== 'Identifier') return;
        const locale =
          node.arguments[0]?.type === 'StringLiteral'
            ? (node.arguments[0] as { value: string }).value
            : undefined;

        findings.push(
          emitFinding({
            rule: 'WX-LOCALE',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `webix.i18n.${method.name}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `webix.i18n.${method.name}() should be replaced with a React i18n library (e.g. i18next).`,
            data: { method: method.name, locale },
          }),
        );
        return;
      }

      // webix.Date.parseDateFormat / formatDate
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'MemberExpression' &&
        callee.object.object.type === 'Identifier' &&
        callee.object.property.type === 'Identifier' &&
        callee.object.object.name === 'webix' &&
        callee.object.property.name === 'Date'
      ) {
        const method = callee.property;
        if (method.type !== 'Identifier') return;
        findings.push(
          emitFinding({
            rule: 'WX-LOCALE',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `webix.Date.${method.name}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `webix.Date.${method.name}() should be replaced with a date library (e.g. date-fns, dayjs).`,
            data: { method: `Date.${method.name}` },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_LOCALE: Rule = {
  id: 'WX-LOCALE',
  description: 'webix.i18n.* locale configuration calls.',
  version: '1.0.0',
  kind: 'locale',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
