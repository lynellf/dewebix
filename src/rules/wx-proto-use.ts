/**
 * WX-PROTO-USE — detects usage of components defined via `webix.proto` / `webix.protoUI`.
 *
 * Reads `ctx.scratch.get('wx-proto:registry')` (populated by WX-PROTO) to get
 * all known proto names, then scans for `view: '<protoName>'` strings where
 * `<protoName>` matches a known proto.
 *
 * Emits one finding per proto-use site with the proto name and source span.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { ObjectProperty } from '@babel/types';

interface ProtoInfo {
  name: string;
  kind: string;
  spanStart: number;
  spanEnd: number;
}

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

  // Read proto registry from WX-PROTO scratch.
  const registry = ctx.scratch?.get(
    'wx-proto:registry',
  ) as Map<string, ProtoInfo> | undefined;
  if (!registry || registry.size === 0) return [];

  const knownNames = new Set(registry.keys());

  traverse.default(ctx.ast, {
    ObjectProperty(path) {
      const prop = path.node as ObjectProperty;
      if (prop.computed) return;
      if (prop.key.type !== 'Identifier' || prop.key.name !== 'view') return;

      const value = prop.value;
      if (value.type !== 'StringLiteral') return;

      const viewType = (value as { value: string }).value;
      if (!knownNames.has(viewType)) return;

      findings.push(
        emitFinding({
          rule: 'WX-PROTO-USE',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId: viewType,
          spanStart: value.start ?? 0,
          spanEnd: value.end ?? 0,
          source,
          confidence: 'high',
          risk: 0,
          suggestedAction: `Proto component '${viewType}' must be migrated to a React component.`,
          data: {
            protoName: viewType,
            usageSpan: { start: value.start ?? 0, end: value.end ?? 0 },
          },
        }),
      );
    },
  });

  return findings;
}

export const WX_PROTO_USE: Rule = {
  id: 'WX-PROTO-USE',
  description: 'Usage of proto-defined custom components.',
  version: '1.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-PROTO'],
  visitor: scan,
};
