/**
 * WX-BIND — stub for M3 full implementation.
 *
 * ## What this rule will detect (M3)
 * `bind()` calls and `$bind` property usage for cross-widget data binding,
 * e.g. `form.bind(dtable)`, `$$('dtable').bind($$('form'))`.
 *
 * Superseded by: M3
 */

import type { Rule } from '../types.js';

export const WX_BIND: Rule = {
  id: 'WX-BIND',
  description: '[STUB — full implementation in M3] Cross-widget bind() calls and $bind usage.',
  version: '0.0.0',
  kind: 'data',
  milestone: 'M3',
  dependencies: ['WX-ID-REF'],
  visitor: () => [],
};
