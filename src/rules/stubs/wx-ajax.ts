/**
 * WX-AJAX — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * `webix.ajax()` calls for data fetching (contrast with native `fetch`).
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_AJAX: Rule = {
  id: 'WX-AJAX',
  description: '[STUB — full implementation in M2] webix.ajax() data-fetch calls.',
  version: '0.0.0',
  kind: 'data',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: () => [],
};
