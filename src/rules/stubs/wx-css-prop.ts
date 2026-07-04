/**
 * WX-CSS-PROP — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * Webix-specific CSS property values in config objects, e.g. `css: 'webix_dark'`.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_CSS_PROP: Rule = {
  id: 'WX-CSS-PROP',
  description: '[STUB — full implementation in M2] webix-specific CSS property values.',
  version: '0.0.0',
  kind: 'style',
  milestone: 'M2',
  dependencies: ['WX-VIEW'],
  visitor: () => [],
};
