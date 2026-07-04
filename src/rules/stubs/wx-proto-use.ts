/**
 * WX-PROTO-USE — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Usage of components defined via `webix.proto` / `webix.protoUI`
 * (consumes WX-PROTO definitions as the source of truth).
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_PROTO_USE: Rule = {
  id: 'WX-PROTO-USE',
  description: '[STUB — full implementation in M2] Usage of proto-defined custom components.',
  version: '0.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-PROTO'],
  visitor: () => [],
};
