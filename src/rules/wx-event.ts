/**
 * WX-EVENT — detects inline `on:` event handler property assignments in Webix configs.
 *
 * Matches patterns like:
 * ```
 * { view: 'button', on: { onItemClick() { … } } }
 * { view: 'list', on: { onAfterSelect(id) { … } } }
 * ```
 *
 * For each handler method, emits one finding with:
 * - `eventName`: the method name (e.g. `'onItemClick'`)
 * - `handlerName`: same as eventName (for consistency)
 *
 * Stores event info in `ctx.scratch` under `'wx-event:handlers'` as a map of
 * eventName → { filePath, spanStart, spanEnd } so WX-EVENT-HANDLER can read it.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { ObjectExpression, ObjectProperty, ObjectMethod, FunctionExpression } from '@babel/types';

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

  // Shared scratch map for WX-EVENT-HANDLER.
  const handlerMap = new Map<
    string,
    { filePath: string; spanStart: number; spanEnd: number }
  >();

  traverse.default(ctx.ast, {
    ObjectProperty(path) {
      const prop = path.node as ObjectProperty;
      if (prop.computed) return;
      if (prop.key.type !== 'Identifier' || prop.key.name !== 'on') return;

      const value = prop.value;
      if (value.type !== 'ObjectExpression') return;

      const handlers = value as ObjectExpression;
      for (const handlerProp of handlers.properties) {
        if (
          handlerProp.type !== 'ObjectProperty' &&
          handlerProp.type !== 'ObjectMethod'
        ) {
          continue;
        }

        const eventName =
          handlerProp.key.type === 'Identifier'
            ? handlerProp.key.name
            : handlerProp.key.type === 'StringLiteral'
              ? ((handlerProp.key as { value: string }).value)
              : null;

        if (!eventName) continue;

        const eventNameVal =
          handlerProp.key.type === 'Identifier'
            ? handlerProp.key.name
            : ((handlerProp.key as { value: string }).value);

        const spanStart = handlerProp.start ?? 0;
        const spanEnd = handlerProp.end ?? 0;

        // Store the function body span so WX-EVENT-HANDLER can find it.
        let bodySpanStart = spanStart;
        let bodySpanEnd = spanEnd;
        if (handlerProp.type === 'ObjectProperty') {
          const objProp = handlerProp as ObjectProperty;
          if (objProp.value.type === 'FunctionExpression') {
            const fn = objProp.value as FunctionExpression;
            bodySpanStart = fn.start ?? spanStart;
            bodySpanEnd = fn.end ?? spanEnd;
          }
        } else if (handlerProp.type === 'ObjectMethod') {
          const method = handlerProp as ObjectMethod;
          if (method.body) {
            bodySpanStart = method.body.start ?? spanStart;
            bodySpanEnd = method.body.end ?? spanEnd;
          }
        }

        handlerMap.set(eventNameVal, {
          filePath: file.filePath,
          spanStart: bodySpanStart,
          spanEnd: bodySpanEnd,
        });

        findings.push(
          emitFinding({
            rule: 'WX-EVENT',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: eventNameVal,
            spanStart,
            spanEnd,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: `Event handler '${eventNameVal}' should be migrated to React event props or useEffect.`,
            data: {
              eventName: eventNameVal,
              handlerName: eventNameVal,
              spanStart,
              spanEnd,
            },
          }),
        );
      }
    },
  });

  // Write handler map to scratch for WX-EVENT-HANDLER.
  if (ctx.scratch) {
    ctx.scratch.set('wx-event:handlers', handlerMap);
  }

  return findings;
}

export const WX_EVENT: Rule = {
  id: 'WX-EVENT',
  description: 'Inline on: event handler property assignments in Webix configs.',
  version: '1.0.0',
  kind: 'event',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: scan,
};
