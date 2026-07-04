/**
 * WX-PROXY-DEF — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Proxy definition via `webix.proxy(name, config)` or `webix.proxy(url, loadFn)`.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_PROXY_DEF: Rule = {
  id: 'WX-PROXY-DEF',
  description: '[STUB — full implementation in M2] webix.proxy() definition.',
  version: '0.0.0',
  kind: 'proxy',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: () => [],
};
