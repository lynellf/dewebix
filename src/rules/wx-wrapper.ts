/**
 * WX-WRAPPER — detects React/Webix wrapper component usage patterns.
 *
 * Fires when ≥1 of these heuristics are present:
 * 1. `useEffect(() => webix.ui(cfg, ref.current), [])` — React hook mounting pattern
 * 2. Component name in `config.knownReactWrapperNames` (e.g. 'WebixView', 'WebixWrapper')
 * 3. `useImperativeHandle(...)` — L1 signal
 * 4. `useEffect(() => { … view.destructor() … }, [])` — explicit cleanup (L0 signal)
 *
 * Confidence is raised to 'high' when ≥2 heuristics fire.
 *
 * The L-classification (L0–L3) is computed by `analyzers/wrappers.ts` in Phase 2,
 * reading the finding's `data_json`.  This visitor only detects and emits.
 */

import * as traverse from '@babel/traverse';
import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';
import type { CallExpression as BabelCallExpression, FunctionDeclaration } from '@babel/types';

const KNOWN_WRAPPER_NAMES = new Set([
  'WebixView',
  'WebixWrapper',
  'WebixComponent',
  'WebixContainer',
]);

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  if (!ctx.ast) return [];
  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  // Track which heuristics fired.
  const fired: string[] = [];
  let componentName = 'unknown';

  traverse.default(ctx.ast, {
    // Heuristic 1: useEffect(() => webix.ui(cfg, ref.current), [])
    CallExpression(path) {
      const node = path.node as BabelCallExpression;
      if (
        node.callee.type === 'Identifier' &&
        node.callee.name === 'useEffect'
      ) {
        const args = node.arguments;
        if (args.length < 2) return;
        const effectFn = args[0] as import('@babel/types').Expression | import('@babel/types').SpreadElement | null | undefined;
        const deps = args[1];

        // Must be webix.ui() call inside the effect function body.
        const hasWebixUi = containsWebixUiCall(effectFn as import('@babel/types').Expression);
        const hasEmptyDeps =
          deps.type === 'ArrayExpression' && deps.elements.length === 0;

        if (hasWebixUi && hasEmptyDeps) {
          fired.push('useEffect-mount');
        }

        // Heuristic 4: destructor cleanup in useEffect
        if (hasEmptyDeps && containsDestructor(effectFn as import('@babel/types').Expression)) {
          fired.push('explicit-cleanup');
        }
      }

      // Heuristic 3: useImperativeHandle — L1 signal.
      if (
        node.callee.type === 'Identifier' &&
        node.callee.name === 'useImperativeHandle'
      ) {
        fired.push('useImperativeHandle');
      }

      // Heuristic 2: known wrapper name as function call.
      if (
        node.callee.type === 'Identifier' &&
        KNOWN_WRAPPER_NAMES.has(node.callee.name)
      ) {
        componentName = node.callee.name;
        fired.push('known-name');
      }
    },

    FunctionDeclaration(path) {
      const node = path.node as FunctionDeclaration;
      if (node.id && KNOWN_WRAPPER_NAMES.has(node.id.name)) {
        componentName = node.id.name;
        fired.push('known-name');
      }
    },
  });

  // Deduplicate fired list.
  const uniqueFired = [...new Set(fired)];
  if (uniqueFired.length > 0) {
    const confidence =
      uniqueFired.length >= 2 ? 'high' : 'medium';
    const start = 0;
    const end = source.length;

    findings.push(
      emitFinding({
        rule: 'WX-WRAPPER',
        filePath: file.filePath,
        astPath: ['Program', 'body'],
        entityId: componentName,
        spanStart: start,
        spanEnd: end,
        source,
        confidence,
        risk: 0,
        suggestedAction: `Wrapper '${componentName}' requires L-classification. Run 'dewebix analyze wrappers'.`,
        data: {
          componentName,
          file: file.filePath,
          spanStart: start,
          spanEnd: end,
          heuristics: uniqueFired,
        },
      }),
    );
  }

  return findings;
}

/** Returns true if the expression tree contains a `webix.ui(...)` call. */
function containsWebixUiCall(node: import('@babel/types').Expression | null | undefined): boolean {
  if (!node) return false;
  if (node.type === 'CallExpression') {
    const call = node as BabelCallExpression;
    if (
      call.callee.type === 'MemberExpression' &&
      call.callee.object.type === 'Identifier' &&
      call.callee.property.type === 'Identifier' &&
      call.callee.object.name === 'webix' &&
      call.callee.property.name === 'ui'
    ) {
      return true;
    }
  }
  if ('body' in node) {
    const body = (node as { body: import('@babel/types').BlockStatement | import('@babel/types').Expression }).body;
    if (Array.isArray(body)) {
      return (body as import('@babel/types').Statement[]).some((s) =>
        s.type === 'ExpressionStatement'
          ? containsWebixUiCall((s as import('@babel/types').ExpressionStatement).expression)
          : false,
      );
    }
    if (body.type === 'BlockStatement') {
      return body.body.some((s) =>
        s.type === 'ExpressionStatement'
          ? containsWebixUiCall((s as import('@babel/types').ExpressionStatement).expression)
          : false,
      );
    }
    return containsWebixUiCall(body as import('@babel/types').Expression);
  }
  return false;
}

/** Returns true if the expression contains a `.destructor()` call. */
function containsDestructor(node: import('@babel/types').Expression | null | undefined): boolean {
  if (!node) return false;
  if (node.type === 'CallExpression') {
    const call = node as BabelCallExpression;
    if (
      call.callee.type === 'MemberExpression' &&
      call.callee.property.type === 'Identifier' &&
      call.callee.property.name === 'destructor'
    ) {
      return true;
    }
  }
  if ('body' in node) {
    const body = (node as { body: import('@babel/types').BlockStatement | import('@babel/types').Expression }).body;
    if (Array.isArray(body)) {
      return (body as import('@babel/types').Statement[]).some((s) =>
        s.type === 'ExpressionStatement'
          ? containsDestructor((s as import('@babel/types').ExpressionStatement).expression)
          : false,
      );
    }
    if (body.type === 'BlockStatement') {
      return body.body.some((s) =>
        s.type === 'ExpressionStatement'
          ? containsDestructor((s as import('@babel/types').ExpressionStatement).expression)
          : false,
      );
    }
    return containsDestructor(body as import('@babel/types').Expression);
  }
  return false;
}

export const WX_WRAPPER: Rule = {
  id: 'WX-WRAPPER',
  description: 'React/Webix wrapper component usage patterns.',
  version: '1.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT', 'WX-UI-ROOT'],
  visitor: scan,
};
