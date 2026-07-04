/**
 * WX-SKIN — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Webix skin constants and class names, e.g. `css: 'webix_dark'` or skin API calls.
 * Skin analysis supports numeric constant tracking for layout analysis.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_SKIN: Rule = {
  id: 'WX-SKIN',
  description: '[STUB — full implementation in M2] Webix skin constants and skin API usage.',
  version: '0.0.0',
  kind: 'style',
  milestone: 'M2',
  dependencies: [],
  visitor: () => [],
};
