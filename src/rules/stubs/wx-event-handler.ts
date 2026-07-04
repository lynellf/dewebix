/**
 * WX-EVENT-HANDLER — auxiliary rule stub for M2 (extends WX-EVENT).
 *
 * ## What this rule will detect (M2)
 * Event handler function bodies and call graphs, enabling the event-scope
 * analysis that maps which handlers touch which widget IDs.
 *
 * ## Why this is an auxiliary rule
 * WX-EVENT captures the `on:` property assignment. WX-EVENT-HANDLER
 * extends those findings with handler body analysis.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_EVENT_HANDLER: Rule = {
  id: 'WX-EVENT-HANDLER',
  description: '[STUB — full implementation in M2] Event handler body and call-graph analysis.',
  version: '0.0.0',
  kind: 'event',
  milestone: 'M2',
  dependencies: ['WX-EVENT'],
  visitor: () => [],
};
