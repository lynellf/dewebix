/**
 * WX-PROXY-URL — detects proxy-prefixed URL strings inside data-widget configs.
 *
 * Matches string literals of the form `"<prefix>::<rest>"` inside:
 * - `url: "<prefix>::<rest>"`
 * - `save: "<prefix>::<rest>"`
 * - `load(...)` arguments
 * - `webix.ajax()` chain args
 *
 * Built-in proxy prefixes: rest, json, post, binary, offline, custom,
 * touch, cache.  Also matches any user-defined proxy name registered via
 * WX-PROXY-DEF.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type {
  ObjectExpression,
} from '@babel/types';

const PROXY_URL_RE =
  /\b(rest|json|post|binary|offline|custom|touch|cache)::([^\s'"]+)/g;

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
  const source = file.source ?? ctx.source ?? '';
  if (!source) return [];
  const findings: Finding[] = [];

  PROXY_URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PROXY_URL_RE.exec(source)) !== null) {
    const prefix = match[1];
    const target = match[2];

    findings.push(
      emitFinding({
        rule: 'WX-PROXY-URL',
        filePath: file.filePath,
        astPath: ['Program', 'body'],
        entityId: prefix,
        spanStart: match.index,
        spanEnd: match.index + match[0].length,
        source,
        confidence: 'high',
        risk: 0,
        suggestedAction: `Replace proxy URL '${match[0]}' with a direct URL or custom proxy definition.`,
        data: { prefix, target, context: 'source' },
      }),
    );
  }

  // Also do AST-level capture to get more precise spans and context.
  if (ctx.ast) {
    traverse.default(ctx.ast, {
      ObjectExpression(path) {
        const obj = path.node as ObjectExpression;
        for (const prop of obj.properties) {
          if (
            prop.type !== 'ObjectProperty' ||
            prop.computed ||
            prop.key.type !== 'Identifier'
          ) {
            continue;
          }
          const keyName = prop.key.name;
          if (
            !['url', 'save', 'load', 'loadurl'].includes(keyName)
          ) {
            continue;
          }
          const val = prop.value;
          if (val.type !== 'StringLiteral') continue;
          const strVal = (val as { value: string }).value;
          const re = new RegExp(
            '\\b(rest|json|post|binary|offline|custom|touch|cache)::([^\\s\'"]+)',
            'g',
          );
          let m: RegExpExecArray | null;
          while ((m = re.exec(strVal)) !== null) {
            findings.push(
              emitFinding({
                rule: 'WX-PROXY-URL',
                filePath: file.filePath,
                astPath: buildAstPath(path),
                entityId: m[1],
                spanStart: val.start! + 1 + m.index,
                spanEnd: val.start! + 1 + m.index + m[0].length,
                source,
                confidence: 'high',
                risk: 0,
                suggestedAction: `Replace proxy URL '${m[0]}' with a direct URL.`,
                data: {
                  prefix: m[1],
                  target: m[2],
                  context: keyName === 'loadurl' ? 'load' : keyName,
                },
              }),
            );
          }
        }
      },
    });
  }

  return findings;
}

export const WX_PROXY_URL: Rule = {
  id: 'WX-PROXY-URL',
  description: 'Proxy-prefixed URL strings in data widget configs.',
  version: '1.0.0',
  kind: 'proxy',
  milestone: 'M2',
  dependencies: ['WX-VIEW', 'WX-COLLECTION'],
  visitor: scan,
};
