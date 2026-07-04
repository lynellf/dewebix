/**
 * WX-ID-REF-MEMBER — auxiliary rule that extends WX-ID-REF with member-chain analysis.
 *
 * Reads `ctx.scratch.get('wx-id-ref:refs')` (populated by WX-ID-REF) to get
 * all `$$('id')` call sites, then for each one, walks the member-access chain
 * (`.config`, `.$view`, `.getBody()`, etc.) and emits findings with the
 * member names.
 *
 * These findings represent "externally consumed API surface" of a widget,
 * which feeds the blast-radius computation in analyzers.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression as BabelCallExpression, MemberExpression, Identifier } from '@babel/types';

interface IdRefInfo {
  id: string;
  spanStart: number;
  spanEnd: number;
}

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  // Read refs from WX-ID-REF scratch.
  const refMap = ctx.scratch?.get(
    'wx-id-ref:refs',
  ) as Map<string, IdRefInfo[]> | undefined;
  if (!refMap) return [];

  traverse.default(ctx.ast, {
    CallExpression(path) {
      const node = path.node as BabelCallExpression;
      if (
        node.callee.type !== 'Identifier' ||
        node.callee.name !== '$$'
      ) {
        return;
      }

      const idArg = node.arguments[0];
      const id =
        idArg?.type === 'StringLiteral'
          ? (idArg as { value: string }).value
          : idArg?.type === 'Identifier'
            ? (idArg as Identifier).name
            : null;

      if (!id) return;

      // Collect member accesses on the $$('id') result.
      if (!path.parentPath) return;
      const parentNode = path.parentPath.node;
      if (parentNode.type !== 'MemberExpression') return;

      const members: string[] = [];
      let current: traverse.NodePath | null = path.parentPath;
      while (current) {
        const n = current.node;
        if (n.type === 'MemberExpression') {
          const mem = n as MemberExpression;
          if (mem.property.type === 'Identifier') {
            members.unshift(mem.property.name);
          }
        }
        current = current.parentPath;
      }

      if (members.length === 0) return;

      const fullEnd = (path.parentPath?.node as MemberExpression)?.end ?? node.end ?? 0;

      findings.push(
        emitFinding({
          rule: 'WX-ID-REF-MEMBER',
          filePath: file.filePath,
          astPath: ['Program', 'body'],
          entityId: id,
          spanStart: node.start ?? 0,
          spanEnd: fullEnd,
          source,
          confidence: 'medium',
          risk: 0,
          suggestedAction: `Widget '$$("${id}")' member access '${members.join('.')}' should be reviewed for React replacement.`,
          data: {
            idRef: id,
            members,
          },
        }),
      );
    },
  });

  return findings;
}

export const WX_ID_REF_MEMBER: Rule = {
  id: 'WX-ID-REF-MEMBER',
  description: 'Extended member chain on $$() widget references.',
  version: '1.0.0',
  kind: 'id',
  milestone: 'M2',
  dependencies: ['WX-ID-REF'],
  visitor: scan,
};
