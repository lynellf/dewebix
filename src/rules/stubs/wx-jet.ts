/**
 * WX-JET — detects Webix Jet view classes, routes, and imports.
 *
 * Matches:
 * - `class Foo extends JetView` — JetView subclass definitions
 * - `class Foo extends webix.jet.JetView` — fully qualified JetView
 * - `import ... from 'webix-jet'` — Jet module imports
 * - `import ... from '@x-jet/webix-jet'` — alternative Jet imports
 * - Jet-specific lifecycle hooks in classes (init, config, ready, etc.)
 * - Jet route configurations (app.config.routes, url() patterns)
 *
 * Captures:
 * - View class names
 * - Import sources
 * - Route patterns
 * - Jet lifecycle methods used
 *
 * Note: Jet applications are reported but NOT migrated (per spec §4 N4).
 * This rule provides inventory for awareness only.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from '../emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from '../types.js';
import type {
  ClassDeclaration,
  ClassExpression,
  Identifier,
  ImportDeclaration,
  StringLiteral,
  MemberExpression,
  CallExpression,
  ImportSpecifier,
  ImportDefaultSpecifier,
  ImportNamespaceSpecifier,
} from '@babel/types';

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

/** Jet lifecycle methods that indicate Jet-specific patterns. */
const JET_LIFECYCLE_METHODS = new Set([
  'init',
  'config',
  'ready',
  'urlChange',
  'use',
  'getView',
  'getRoot',
]);

/** Check if this is a Jet-related import source. */
function isJetImport(source: string): boolean {
  const jetPatterns = [
    'webix-jet',
    'webix_jet',
    '@x-jet/webix-jet',
    'x-jet',
  ];
  return jetPatterns.some((p) => source.toLowerCase().includes(p));
}

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  traverse.default(ctx.ast, {
    ImportDeclaration(path) {
      const node = path.node as ImportDeclaration;
      const sourceValue = (node.source as StringLiteral).value;

      if (isJetImport(sourceValue)) {
        // Collect imported names
        const imports: string[] = [];
        for (const spec of node.specifiers) {
          if (spec.type === 'ImportSpecifier') {
            const imported = (spec as ImportSpecifier).imported;
            if (imported.type === 'Identifier') {
              imports.push(imported.name);
            }
          } else if (spec.type === 'ImportDefaultSpecifier') {
            imports.push((spec as ImportDefaultSpecifier).local.name);
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            imports.push((spec as ImportNamespaceSpecifier).local.name);
          }
        }

        findings.push(
          emitFinding({
            rule: 'WX-JET',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `jet-import:${sourceValue}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: 'Inventory: Jet views require manual migration to React Router.',
            data: {
              importSource: sourceValue,
              imports,
            },
          }),
        );
      }
    },

    ClassDeclaration(path) {
      checkClass(path, file, source, findings);
    },

    ClassExpression(path) {
      checkClass(path, file, source, findings);
    },

    // Detect Jet route patterns: this.jet('path') or url('path')
    CallExpression(path) {
      const node = path.node as CallExpression;
      const callee = node.callee;

      // Pattern: this.jet('path')
      if (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'ThisExpression' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'jet'
      ) {
        const pathArg = node.arguments[0];
        let routePath: string | undefined;
        if (pathArg?.type === 'StringLiteral') {
          routePath = (pathArg as StringLiteral).value;
        }

        findings.push(
          emitFinding({
            rule: 'WX-JET',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `jet-route:${routePath ?? 'unknown'}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'high',
            risk: 0,
            suggestedAction: 'Inventory: Jet route requires migration to React Router.',
            data: {
              type: 'route',
              routePath,
            },
          }),
        );
      }

      // Pattern: url('path') or addSubRoute('path')
      if (
        callee.type === 'Identifier' &&
        (callee.name === 'url' || callee.name === 'addSubRoute')
      ) {
        const pathArg = node.arguments[0];
        let routePath: string | undefined;
        if (pathArg?.type === 'StringLiteral') {
          routePath = (pathArg as StringLiteral).value;
        }

        findings.push(
          emitFinding({
            rule: 'WX-JET',
            filePath: file.filePath,
            astPath: buildAstPath(path),
            entityId: `jet-route:${routePath ?? 'unknown'}`,
            spanStart: node.start ?? 0,
            spanEnd: node.end ?? 0,
            source,
            confidence: 'medium',
            risk: 0,
            suggestedAction: 'Inventory: Jet route pattern requires migration to React Router.',
            data: {
              type: callee.name === 'url' ? 'route' : 'subroute',
              routePath,
            },
          }),
        );
      }
    },
  });

  return findings;
}

function checkClass(
  path: traverse.NodePath,
  file: RuleFile,
  source: string,
  findings: Finding[],
): void {
  const node = path.node as ClassDeclaration | ClassExpression;
  const superClass = node.superClass;

  // Check for JetView inheritance
  let isJetView = false;
  let extendsClass = 'unknown';

  if (superClass?.type === 'Identifier') {
    extendsClass = (superClass as Identifier).name;
    isJetView = extendsClass === 'JetView';
  } else if (superClass?.type === 'MemberExpression') {
    const me = superClass as MemberExpression;

    // Pattern: webix.jet.JetView (nested member expression)
    // me.object = webix.jet (MemberExpression)
    // me.property = JetView (Identifier)
    if (
      me.property.type === 'Identifier' &&
      (me.property as Identifier).name === 'JetView'
    ) {
      // Check if me.object is webix.jet (another MemberExpression)
      if (
        me.object.type === 'MemberExpression' &&
        (me.object as MemberExpression).property.type === 'Identifier' &&
        ((me.object as MemberExpression).property as Identifier).name === 'jet'
      ) {
        const innerObj = (me.object as MemberExpression).object;
        if (innerObj.type === 'Identifier' && (innerObj as Identifier).name === 'webix') {
          isJetView = true;
          extendsClass = 'webix.jet.JetView';
        }
      }
      // Also check for simpler patterns like OtherModule.JetView
      else if (me.object.type === 'Identifier') {
        isJetView = true;
        extendsClass = `${(me.object as Identifier).name}.JetView`;
      }
    }
  }

  if (!isJetView) return;

  // Extract class name
  const className = node.id?.type === 'Identifier'
    ? (node.id as Identifier).name
    : 'AnonymousJetView';

  // Collect Jet lifecycle methods used in the class
  const lifecycleMethods: string[] = [];
  const body = node.body?.body ?? [];
  for (const member of body) {
    if (member.type === 'ClassMethod' && member.key.type === 'Identifier') {
      const methodName = (member.key as Identifier).name;
      if (JET_LIFECYCLE_METHODS.has(methodName)) {
        lifecycleMethods.push(methodName);
      }
    }
  }

  findings.push(
    emitFinding({
      rule: 'WX-JET',
      filePath: file.filePath,
      astPath: buildAstPath(path),
      entityId: `jet-view:${className}`,
      spanStart: node.start ?? 0,
      spanEnd: node.end ?? 0,
      source,
      confidence: 'high',
      risk: 0,
      suggestedAction: 'Inventory: JetView requires manual migration to React component + React Router.',
      data: {
        className,
        extendsClass,
        lifecycleMethods,
      },
    }),
  );
}

export const WX_JET: Rule = {
  id: 'WX-JET',
  description: 'Webix Jet view classes, routes, and imports (inventory only — migration is out of scope).',
  version: '1.0.0',
  kind: 'jet',
  milestone: 'M1',
  dependencies: ['WX-IMPORT', 'WX-VIEW', 'WX-EVENT'],
  visitor: scan,
};
