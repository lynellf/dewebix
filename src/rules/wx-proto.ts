/**
 * WX-PROTO — detects `webix.proto` and `webix.protoUI` prototype chain definitions.
 *
 * Matches:
 * - `webix.proto(config, parent1, parent2, ...)`
 * - `webix.protoUI(config, parent1, parent2, ...)`
 *
 * Extracts the `$name` from the config object (or derives a name from the call
 * context) to seed the proto registry that WX-PROTO-USE consumes.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression, ObjectExpression, ObjectProperty } from '@babel/types';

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

      if (
        callee.type !== 'MemberExpression' ||
        callee.object.type !== 'Identifier' ||
        callee.object.name !== 'webix' ||
        callee.property.type !== 'Identifier'
      ) {
        return;
      }

      const method = callee.property.name;
      if (!/^(proto|protoUI)$/.test(method)) return;

      const firstArg = node.arguments[0];
      if (!firstArg || firstArg.type !== 'ObjectExpression') return;

      const config = firstArg as ObjectExpression;

      // Try to extract $name from the config.
      const nameProp = (config.properties as ObjectProperty[]).find(
        (p) =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === '$name' &&
          p.value.type === 'StringLiteral',
      );

      const protoName = nameProp
        ? ((nameProp.value as { value: string }).value)
        : `anonymous-${method}`;

      findings.push(
        emitFinding({
          rule: 'WX-PROTO',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId: protoName,
          spanStart: node.start ?? 0,
          spanEnd: node.end ?? 0,
          source,
          confidence: 'high',
          risk: 0,
          suggestedAction: `Custom proto '${protoName}' must be migrated to a React component class or function.`,
          data: {
            name: protoName,
            kind: method,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
          },
        }),
      );
    },
  });

  return findings;
}

export const WX_PROTO: Rule = {
  id: 'WX-PROTO',
  description: 'webix.proto / webix.protoUI prototype chain definitions.',
  version: '1.0.0',
  kind: 'jet',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
