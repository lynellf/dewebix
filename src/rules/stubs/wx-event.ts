/**
 * WX-EVENT — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Inline `on:` event handler property assignments in Webix view configs,
 * e.g. `{ view: 'button', on: { onItemClick() { … } } }`.
 *
 * ## Why this is a stub
 * M2 implements the full event-scope analysis and event-handler chain
 * tracking. This stub returns `[]` so the rule ID is registered and
 * `dewebix explain WX-EVENT` can show the deferred status.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_EVENT: Rule = {
  id: 'WX-EVENT',
  description: '[STUB — full implementation in M2] Inline on: event handler assignments.',
  version: '0.0.0',
  kind: 'event',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: () => [],
};
