/**
 * WX-PROXY-URL — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Proxy URL references in `url: 'proxy::…'` or `url: 'rest::…'` patterns
 * within DataCollection, DataTable, and other data widget configs.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_PROXY_URL: Rule = {
  id: 'WX-PROXY-URL',
  description: '[STUB — full implementation in M2] Proxy URL references in data widget configs.',
  version: '0.0.0',
  kind: 'proxy',
  milestone: 'M2',
  dependencies: ['WX-VIEW', 'WX-COLLECTION'],
  visitor: () => [],
};
