/**
 * WX-PROXY-DEF — detects `webix.proxy.<name> = { ... }` assignments.
 *
 * Matches:
 * - `webix.proxy.<name> = { $proxy: true, load(view, params) { … }, save(view, data) { … }, result(data) { … } }`
 * - `webix.proto({ $proxy: true, load(view, params) { … } })` where the object has proxy markers
 *
 * `data_json.transformBody` captures the verbatim source slice for each of
 * the `load`/`save`/`result` function expressions so that the proxies
 * analyzer can reproduce them byte-exactly (§6.4 contract).
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type {
  AssignmentExpression,
  MemberExpression,
  ObjectExpression,
  ObjectProperty,
  ObjectMethod,
  FunctionExpression,
  CallExpression,
} from '@babel/types';

const WEBIX_PROXY_RE = /^(?:load|save|result)$/;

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
    AssignmentExpression(path) {
      const node = path.node as AssignmentExpression;
      if (node.left.type !== 'MemberExpression') return;
      const left = node.left as MemberExpression;
      // Must be webix.proxy.<name>
      if (
        left.object.type !== 'MemberExpression' ||
        left.object.object.type !== 'Identifier' ||
        left.object.property.type !== 'Identifier' ||
        left.object.object.name !== 'webix' ||
        left.object.property.name !== 'proxy'
      ) {
        return;
      }
      if (left.property.type !== 'Identifier') return;

      const proxyName = left.property.name;
      const value = node.right;
      if (value.type !== 'ObjectExpression') return;

      const objExpr = value as ObjectExpression;
      const hasProxy = objExpr.properties.some(
        (p) =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === '$proxy',
      );
      if (!hasProxy) return;

      const spans = extractProxySpans(source, objExpr);

      findings.push(
        emitFinding({
          rule: 'WX-PROXY-DEF',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId: proxyName,
          spanStart: node.start ?? 0,
          spanEnd: node.end ?? 0,
          source,
          confidence: 'high',
          risk: 0,
          suggestedAction: `Proxy '${proxyName}' must be migrated to a React data-fetching pattern.`,
          data: {
            name: proxyName,
            hasLoad: spans.hasLoad,
            hasSave: spans.hasSave,
            hasResult: spans.hasResult,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            transformBody: spans.transformBody ?? undefined,
          },
        }),
      );
    },

    // Also catch webix.proto({ $proxy: true, ... })
    CallExpression(path) {
      const node = path.node as CallExpression;
      const callee = node.callee;
      if (
        callee.type !== 'MemberExpression' ||
        callee.object.type !== 'Identifier' ||
        callee.property.type !== 'Identifier' ||
        callee.object.name !== 'webix' ||
        !/^(proto|protoUI)$/.test(callee.property.name)
      ) {
        return;
      }
      const firstArg = node.arguments[0];
      if (!firstArg || firstArg.type !== 'ObjectExpression') return;
      const objExpr = firstArg as ObjectExpression;
      const proxyProp = (objExpr.properties as ObjectProperty[]).find(
        (p) =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === '$proxy',
      );
      if (!proxyProp || proxyProp.value.type !== 'BooleanLiteral') return;

      const spans = extractProxySpans(source, objExpr);
      const nameProp = (objExpr.properties as ObjectProperty[]).find(
        (p) =>
          p.type === 'ObjectProperty' &&
          !p.computed &&
          p.key.type === 'Identifier' &&
          p.key.name === '$name' &&
          p.value.type === 'StringLiteral',
      );
      const proxyName = nameProp
        ? ((nameProp.value as { value: string }).value)
        : 'anonymous';

      findings.push(
        emitFinding({
          rule: 'WX-PROXY-DEF',
          filePath: file.filePath,
          astPath: buildAstPath(path),
          entityId: proxyName,
          spanStart: node.start ?? 0,
          spanEnd: node.end ?? 0,
          source,
          confidence: 'high',
          risk: 0,
          suggestedAction: `Proxy '${proxyName}' defined via webix.proto must be migrated to React.`,
          data: {
            name: proxyName,
            hasLoad: spans.hasLoad,
            hasSave: spans.hasSave,
            hasResult: spans.hasResult,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            transformBody: spans.transformBody ?? undefined,
          },
        }),
      );
    },
  });

  return findings;
}

interface ProxySpans {
  hasLoad: boolean;
  hasSave: boolean;
  hasResult: boolean;
  transformBody?: string;
}

/**
 * Walk the proxy object and capture `load`, `save`, `result` function spans.
 * `transformBody` is the concatenated verbatim source for all three (if present).
 * Handles both `ObjectProperty` with FunctionExpression value and shorthand `ObjectMethod`.
 */
function extractProxySpans(
  source: string,
  objExpr: ObjectExpression,
): ProxySpans {
  const spans: ProxySpans = { hasLoad: false, hasSave: false, hasResult: false };
  const bodyParts: string[] = [];

  for (const prop of objExpr.properties) {
    // Handle shorthand method: { load(view) {} }
    if (prop.type === 'ObjectMethod') {
      const method = prop as ObjectMethod;
      if (method.key.type !== 'Identifier') continue;
      const key = method.key.name;
      if (!WEBIX_PROXY_RE.test(key)) continue;
      if (key === 'load') spans.hasLoad = true;
      if (key === 'save') spans.hasSave = true;
      if (key === 'result') spans.hasResult = true;
      if (method.start != null && method.end != null) {
        bodyParts.push(source.slice(method.start, method.end));
      }
      continue;
    }

    // Handle regular property: { load: function() {} }
    if (prop.type !== 'ObjectProperty') continue;
    const objProp = prop as ObjectProperty;
    if (objProp.computed) continue;
    if (objProp.key.type !== 'Identifier') continue;
    const key = objProp.key.name;
    if (!WEBIX_PROXY_RE.test(key)) continue;

    const val = objProp.value;
    if (val.type === 'FunctionExpression') {
      const fn = val as FunctionExpression;
      if (key === 'load') spans.hasLoad = true;
      if (key === 'save') spans.hasSave = true;
      if (key === 'result') spans.hasResult = true;
      if (fn.start != null && fn.end != null) {
        bodyParts.push(source.slice(fn.start, fn.end));
      }
    }
  }

  if (bodyParts.length > 0) {
    spans.transformBody = bodyParts.join('\n');
  }

  return spans;
}

export const WX_PROXY_DEF: Rule = {
  id: 'WX-PROXY-DEF',
  description: 'webix.proxy() proxy definition with load/save/result endpoints.',
  version: '1.0.0',
  kind: 'proxy',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: scan,
};
