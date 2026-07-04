/**
 * WX-DP — stub for M3 full implementation.
 *
 * ## What this rule will detect (M3)
 * DataProcessor (`webix.DataProcessor`) instances and their configuration,
 * including `attach` calls and the `on:` handler chain that connects
 * DataProcessors to UI widgets.
 *
 * Superseded by: M3
 */

import type { Rule } from '../types.js';

export const WX_DP: Rule = {
  id: 'WX-DP',
  description: '[STUB — full implementation in M3] DataProcessor instantiation and config.',
  version: '0.0.0',
  kind: 'data',
  milestone: 'M3',
  dependencies: ['WX-IMPORT', 'WX-VIEW'],
  visitor: () => [],
};
