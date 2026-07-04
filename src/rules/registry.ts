/**
 * Rule registry — single source of truth for all 27 rule IDs.
 *
 * Architecture: rule files export their Rule objects as named exports.
 * This module imports all rules and registers them.
 * NO circular imports: rule files import from ./types.js and ./emit.js only.
 */

import type { Rule, RuleKind, RuleMilestone } from './types.js';

// ─── Registry storage ─────────────────────────────────────────────────────────

const registry = new Map<string, Rule>();

// ─── Public API ────────────────────────────────────────────────────────────────

/**
 * Register a rule in the global registry.
 * Throws if a rule with the same `id` is already registered.
 */
export function registerRule(rule: Rule): void {
  if (registry.has(rule.id)) {
    throw new Error(`[registry] Rule '${rule.id}' is already registered`);
  }
  registry.set(rule.id, rule);
}

/**
 * Return the rule with the given `id`, or `undefined` if not found.
 */
export function getRule(id: string): Rule | undefined {
  return registry.get(id);
}

/**
 * Return all registered rules, in definition order.
 */
export function allRules(): Rule[] {
  return Array.from(registry.values());
}

/**
 * Return all rules of a given `kind`.
 */
export function rulesFor(kind: RuleKind): Rule[] {
  return allRules().filter((r) => r.kind === kind);
}

/**
 * Return all rules for a given `milestone`.
 */
export function rulesForMilestone(milestone: RuleMilestone): Rule[] {
  return allRules().filter((r) => r.milestone === milestone);
}

/**
 * Return all rule IDs registered in this milestone's registry.
 */
export function allRuleIds(): string[] {
  return allRules().map((r) => r.id);
}

// ─── Register stubs (M2 / M3 / M4) ───────────────────────────────────────────

import { WX_EVENT } from './stubs/wx-event.js';
registerRule(WX_EVENT);

import { WX_TEMPLATE } from './stubs/wx-template.js';
registerRule(WX_TEMPLATE);

import { WX_CSS_PROP } from './stubs/wx-css-prop.js';
registerRule(WX_CSS_PROP);

import { WX_SKIN } from './stubs/wx-skin.js';
registerRule(WX_SKIN);

import { WX_HTML_HELPER } from './stubs/wx-html-helper.js';
registerRule(WX_HTML_HELPER);

import { WX_LOCALE } from './stubs/wx-locale.js';
registerRule(WX_LOCALE);

import { WX_MISC_GLOBAL } from './stubs/wx-misc-global.js';
registerRule(WX_MISC_GLOBAL);

import { WX_WRAPPER } from './stubs/wx-wrapper.js';
registerRule(WX_WRAPPER);

import { WX_PROXY_DEF } from './stubs/wx-proxy-def.js';
registerRule(WX_PROXY_DEF);

import { WX_PROXY_URL } from './stubs/wx-proxy-url.js';
registerRule(WX_PROXY_URL);

import { WX_AJAX } from './stubs/wx-ajax.js';
registerRule(WX_AJAX);

import { WX_PROTO } from './stubs/wx-proto.js';
registerRule(WX_PROTO);

import { WX_PROTO_USE } from './stubs/wx-proto-use.js';
registerRule(WX_PROTO_USE);

import { WX_ID_REF_MEMBER } from './stubs/wx-id-ref-member.js';
registerRule(WX_ID_REF_MEMBER);

import { WX_EVENT_HANDLER } from './stubs/wx-event-handler.js';
registerRule(WX_EVENT_HANDLER);

import { WX_LAYOUT } from './stubs/wx-layout.js';
registerRule(WX_LAYOUT);

import { WX_DP } from './stubs/wx-dp.js';
registerRule(WX_DP);

import { WX_SYNC } from './stubs/wx-sync.js';
registerRule(WX_SYNC);

import { WX_BIND } from './stubs/wx-bind.js';
registerRule(WX_BIND);

import { WX_JET } from './stubs/wx-jet.js';
registerRule(WX_JET);

// ─── Register M1 rule implementations ────────────────────────────────────────

import { WX_IMPORT } from './wx-import.js';
registerRule(WX_IMPORT);

import { WX_UI_ROOT } from './wx-ui-root.js';
registerRule(WX_UI_ROOT);

import { WX_VIEW } from './wx-view.js';
registerRule(WX_VIEW);

import { WX_ID_DEF } from './wx-id-def.js';
registerRule(WX_ID_DEF);

import { WX_ID_REF } from './wx-id-ref.js';
registerRule(WX_ID_REF);

import { WX_CSS_SELECTOR } from './wx-css-selector.js';
registerRule(WX_CSS_SELECTOR);

import { WX_COLLECTION } from './wx-collection.js';
registerRule(WX_COLLECTION);
