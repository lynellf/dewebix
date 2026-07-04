/**
 * WX-JET — stub for M4 full implementation.
 *
 * ## What this rule will detect (M4)
 * Webix Jet view classes, routes, and URL patterns. Full inventory of
 * Jet-specific constructs including:
 * - `webix-jet` view class definitions
 * - Jet route decorators / configurations
 * - Jet module imports
 * - Jet-specific lifecycle hooks (`init()`, `config()`, `ready()`, etc.)
 *
 * Superseded by: M4
 */

import type { Rule } from '../types.js';

export const WX_JET: Rule = {
  id: 'WX-JET',
  description: '[STUB — full implementation in M4] Webix Jet view classes and routes.',
  version: '0.0.0',
  kind: 'jet',
  milestone: 'M4',
  dependencies: ['WX-IMPORT', 'WX-VIEW', 'WX-EVENT'],
  visitor: () => [],
};
