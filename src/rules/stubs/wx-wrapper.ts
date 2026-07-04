/**
 * WX-WRAPPER — stub for M2 full implementation.
 *
 * ## What this rule will detect (M2)
 * React/Webix wrapper component usage patterns (e.g. `<WebixView>`,
 * `WebixWrapper` patterns). Requires the 4 wrapper detection heuristics
 * plus L0–L3 classification per the spec §6.2.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_WRAPPER: Rule = {
  id: 'WX-WRAPPER',
  description: '[STUB — full implementation in M2] React/Webix wrapper component patterns.',
  version: '0.0.0',
  kind: 'ui',
  milestone: 'M2',
  dependencies: ['WX-IMPORT', 'WX-UI-ROOT'],
  visitor: () => [],
};
