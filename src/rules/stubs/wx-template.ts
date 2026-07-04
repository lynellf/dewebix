/**
 * WX-TEMPLATE — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Template strings in Webix view configs, e.g. `{ template: 'Total: {#commonNum#}' }`.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_TEMPLATE: Rule = {
  id: 'WX-TEMPLATE',
  description: '[STUB — full implementation in M2] Webix template strings.',
  version: '0.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: () => [],
};
