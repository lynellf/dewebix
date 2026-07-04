/**
 * Rule visitors — public API.
 *
 * ## High-level usage
 *
 * ```ts
 * import { runRulesOnFile } from 'src/rules/run.js';
 * // OR (higher-level, via cache-aware scanner):
 * import { runRulesOnSource } from 'src/rules/run.js';
 * ```
 *
 * ## Registry introspection
 *
 * ```ts
 * import { allRules, getRule, rulesFor, rulesForMilestone } from 'src/rules/index.js';
 *
 * allRules();               // → Rule[]  (all 27 rules registered)
 * getRule('WX-IMPORT');     // → Rule | undefined
 * rulesFor('view');          // → Rule[]
 * rulesForMilestone('M1');  // → Rule[]  (the 7 implemented rules)
 * ```
 */

// Re-export all public types.
export type {
  Confidence,
  Finding,
  Rule,
  RuleContext,
  RuleFile,
  RuleKind,
  RuleMilestone,
  RuleVisitor,
} from './types.js';

// Re-export EmitOptions from emit.ts.
export type { EmitOptions } from './emit.js';

// Re-export emit helpers.
export { emitFinding } from './emit.js';

// Re-export registry functions (side-effect: all rules register on first import).
export { allRuleIds, allRules, getRule, registerRule, rulesFor, rulesForMilestone } from './registry.js';

// Re-export run helpers.
export { runRulesOnFile, runRulesOnSource } from './run.js';

// Re-export dispatch for advanced consumers.
export { dispatchRules } from './dispatch.js';
