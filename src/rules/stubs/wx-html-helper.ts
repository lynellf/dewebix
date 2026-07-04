/**
 * WX-HTML-HELPER — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Usage of `webix.html.*` helper functions, e.g. `webix.html.add()`, `webix.html.remove()`.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_HTML_HELPER: Rule = {
  id: 'WX-HTML-HELPER',
  description: '[STUB — full implementation in M2] webix.html.* helper usage.',
  version: '0.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: () => [],
};
