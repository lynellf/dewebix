/**
 * WX-MISC-GLOBAL — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Miscellaneous global Webix APIs not covered by other rules, e.g.
 * `webix.plugin()`, `webix.ready()`, `webix.confirm()`, etc.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_MISC_GLOBAL: Rule = {
  id: 'WX-MISC-GLOBAL',
  description: '[STUB — full implementation in M2] Miscellaneous global webix.* APIs.',
  version: '0.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: () => [],
};
