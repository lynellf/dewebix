/**
 * WX-PROTO — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * `webix.proto` and `webix.protoUI` prototype chain definitions,
 * the mechanism for creating custom Webix components.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_PROTO: Rule = {
  id: 'WX-PROTO',
  description: '[STUB — full implementation in M2] webix.proto / webix.protoUI prototype defs.',
  version: '0.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: () => [],
};
