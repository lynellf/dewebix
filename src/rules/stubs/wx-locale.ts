/**
 * WX-LOCALE — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * `webix.i18n.*` locale configuration, e.g. `webix.i18n.setLocale()`,
 * `webix.Date` locale methods, and `$$('x').locale` usage.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_LOCALE: Rule = {
  id: 'WX-LOCALE',
  description: '[STUB — full implementation in M2] webix.i18n.* locale configuration.',
  version: '0.0.0',
  kind: 'locale',
  milestone: 'M2',
  dependencies: ['WX-IMPORT'],
  visitor: () => [],
};
