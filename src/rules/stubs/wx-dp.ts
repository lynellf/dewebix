/**
 * WX-DP — detects DataProcessor instantiations and configurations.
 *
 * Matches:
 * - `webix.dp(widgetId)` function call
 * - `new webix.DataProcessor({ url: '...' })` constructor call
 * - `save:` property on data views (detected via WX-VIEW config analysis)
 *
 * Captures:
 * - Target view/collection id being autosaved
 * - Endpoint URL (from `url:` or `master:` config)
 * - Operations implied (insert/update/delete based on `autoupdate`, `autoinject`, etc.)
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from '../emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from '../types.js';
import type { CallExpression, NewExpression, ObjectExpression, ObjectProperty, StringLiteral, Identifier } from '@babel/types';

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

/** Extract boolean/string config flags from DataProcessor config. */
function extractDpConfig(arg: unknown): Record<string, unknown> {
  if (!arg || (arg as { type?: string }).type !== 'ObjectExpression') return {};
  const props = (arg as ObjectExpression).properties as ObjectProperty[];
  const result: Record<string, unknown> = {};

  for (const prop of props) {
    if (prop.type !== 'ObjectProperty' || prop.computed) continue;
    if (prop.key.type !== 'Identifier') continue;
    const key = prop.key.name;

    if (prop.value.type === 'StringLiteral') {
      result[key] = (prop.value as StringLiteral).value;
    } else if (prop.value.type === 'BooleanLiteral') {
      result[key] = (prop.value as { value: boolean }).value;
    } else if (prop.value.type === 'Identifier') {
      result[key] = (prop.value as Identifier).name;
    }
  }

  return result;
}

/** Infer operations from DataProcessor config. */
function inferOperations(config: Record<string, unknown>): string[] {
  const ops: string[] = [];

  // Default behavior: DataProcessor autosaves all operations
  if (config['autoupdate'] !== false) ops.push('update');
  if (config['autoinject'] !== false) ops.push('insert');
  if (config['autodelete'] !== false) ops.push('delete');

  // Check for explicit operations config
  if (config['operations']) {
    const opsVal = config['operations'];
    if (typeof opsVal === 'string') {
      ops.push(...opsVal.split(',').map((s) => s.trim()));
    }
  }

  return ops.length > 0 ? ops : ['insert', 'update', 'delete'];
}

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    CallExpression(path) {
      const node = path.node as CallExpression;
      const callee = node.callee;

      // Detect: webix.dp(widgetId) or webix.dp(widget, config)
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'webix' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'dp'
      ) {
        // First argument is typically the widget id or element
        let targetId: string | undefined;
        const firstArg = node.arguments[0];

        if (firstArg) {
          if (firstArg.type === 'StringLiteral') {
            targetId = (firstArg as StringLiteral).value;
          } else if (firstArg.type === 'Identifier') {
            targetId = (firstArg as Identifier).name;
          }
        }

        const configObj = node.arguments[1];
        const config = extractDpConfig(configObj);
        const url = config['url'] as string | undefined;
        const operations = inferOperations(config);

        findings.push(
          emitFinding({
            rule: 'WX-DP',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: targetId ?? 'dataprocessor',
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 1,
            suggestedAction: 'Migrate DataProcessor autosave to explicit mutation calls with React state.',
            data: {
              type: 'function-call',
              targetId,
              url,
              master: config['master'] as string | undefined,
              operations,
            },
          }),
        );
      }
    },

    NewExpression(path) {
      const node = path.node as NewExpression;
      const callee = node.callee;

      // Detect: new webix.DataProcessor(config)
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'webix' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'DataProcessor'
      ) {
        const configObj = node.arguments[0];
        const config = extractDpConfig(configObj);
        const url = config['url'] as string | undefined;
        const master = config['master'] as string | undefined;
        const operations = inferOperations(config);

        findings.push(
          emitFinding({
            rule: 'WX-DP',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: 'dataprocessor',
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 1,
            suggestedAction: 'Migrate DataProcessor autosave to explicit mutation calls with React state.',
            data: {
              type: 'constructor',
              url,
              master,
              operations,
            },
          }),
        );
      }
    },
  });

  return findings;
}

export const WX_DP: Rule = {
  id: 'WX-DP',
  description: 'DataProcessor instantiation and autosave configuration.',
  version: '1.0.0',
  kind: 'data',
  milestone: 'M1',
  dependencies: ['WX-IMPORT', 'WX-VIEW'],
  visitor: scan,
};
