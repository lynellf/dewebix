/**
 * WX-EVENT-HANDLER — auxiliary rule that analyses event handler function bodies.
 *
 * Reads `ctx.scratch.get('wx-event:handlers')` (populated by WX-EVENT) to
 * get event handler spans, then traverses the handler bodies to collect
 * identifier references (function calls, variable reads) as a proxy for
 * the blast radius of each event.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { Identifier, BlockStatement, FunctionExpression as BabelFunctionExpression, ArrowFunctionExpression as BabelArrowFunctionExpression, ObjectMethod as BabelObjectMethod } from '@babel/types';

interface HandlerInfo {
  filePath: string;
  spanStart: number;
  spanEnd: number;
}

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  // Read event map from WX-EVENT scratch.
  const handlerMap = ctx.scratch?.get(
    'wx-event:handlers',
  ) as Map<string, HandlerInfo> | undefined;
  if (!handlerMap || handlerMap.size === 0) return [];

  // For each handler in the map, collect identifier refs from its body.
  for (const [eventName, info] of handlerMap) {
    if (info.filePath !== file.filePath) continue;
    const calls = new Set<string>();

    // Re-traverse AST to find handler function at the stored span.
    let found = false;
    traverse.default(ctx.ast, {
      FunctionExpression(innerPath) {
        const fn = innerPath.node as BabelFunctionExpression;
        if (
          fn.start != null &&
          info.spanStart != null &&
          Math.abs(fn.start - info.spanStart) < 5
        ) {
          collectIdentifierRefs(fn.body, calls);
          found = true;
          innerPath.stop();
        }
      },
      ArrowFunctionExpression(innerPath) {
        const arrow = innerPath.node as BabelArrowFunctionExpression;
        if (
          arrow.start != null &&
          info.spanStart != null &&
          Math.abs(arrow.start - info.spanStart) < 5
        ) {
          if (arrow.body.type === 'BlockStatement') {
            collectIdentifierRefs(arrow.body, calls);
          }
          found = true;
          innerPath.stop();
        }
      },
      ObjectMethod(innerPath) {
        const method = innerPath.node as BabelObjectMethod;
        if (
          method.start != null &&
          info.spanStart != null &&
          Math.abs(method.start - info.spanStart) < 5
        ) {
          collectIdentifierRefs(method.body, calls);
          found = true;
          innerPath.stop();
        }
      },
    });

    if (found && calls.size > 0) {
      findings.push(
        emitFinding({
          rule: 'WX-EVENT-HANDLER',
          filePath: file.filePath,
          astPath: ['Program', 'body'],
          entityId: eventName,
          spanStart: info.spanStart,
          spanEnd: info.spanEnd,
          source,
          confidence: 'medium',
          risk: 0,
          suggestedAction: `Analyze event '${eventName}' for external widget dependencies.`,
          data: {
            eventName,
            calls: [...calls],
          },
        }),
      );
    }
  }

  return findings;
}

/** Recursively collect Identifier names referenced in a BlockStatement. */
function collectIdentifierRefs(
  node: BlockStatement | null | undefined,
  into: Set<string>,
): void {
  if (!node) return;

  // Traverse the block body to collect identifiers.
  traverse.default(node as unknown as import('@babel/types').Program, {
    Identifier(ipath) {
      into.add((ipath.node as Identifier).name);
    },
  });
}

export const WX_EVENT_HANDLER: Rule = {
  id: 'WX-EVENT-HANDLER',
  description: 'Event handler body and call-graph analysis.',
  version: '1.0.0',
  kind: 'event',
  milestone: 'M2',
  dependencies: ['WX-EVENT'],
  visitor: scan,
};
