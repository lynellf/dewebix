/**
 * WX-LAYOUT — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Layout container widgets (`rows`, `cols`, `cells`, `body`) and their
 * structural nesting. Requires the §6.3 layout tree builder that constructs
 * a parent-child view hierarchy from the AST.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_LAYOUT: Rule = {
  id: 'WX-LAYOUT',
  description: '[STUB — full implementation in M2] Layout container view structures.',
  version: '0.0.0',
  kind: 'view',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: () => [],
};
