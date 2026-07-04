/**
 * WX-SYNC — stub for M3 full implementation.
 *
 * ## What this rule will detect (M3)
 * `sync()` calls between DataCollection / DataTable instances, e.g.
 * `grid.sync(collection)`, and the associated state coupling this creates.
 *
 * Superseded by: M3
 */

import type { Rule } from '../types.js';

export const WX_SYNC: Rule = {
  id: 'WX-SYNC',
  description: '[STUB — full implementation in M3] DataCollection / widget sync() calls.',
  version: '0.0.0',
  kind: 'data',
  milestone: 'M3',
  dependencies: ['WX-COLLECTION', 'WX-VIEW'],
  visitor: () => [],
};
