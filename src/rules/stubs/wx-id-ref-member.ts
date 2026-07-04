/**
 * WX-ID-REF-MEMBER — auxiliary rule stub for M2 (extends WX-ID-REF).
 *
 * ## What this rule will detect (M2)
 * Member access chains on $$() references that go beyond method calls,
 * e.g. `$$('x').$view`, `$$('x').config`, `$$('x').getBody()`.
 * These are the "externally consumed API" patterns that WX-ID-REF seeds
 * but cannot fully classify without scope/type analysis.
 *
 * ## Why this is an auxiliary rule
 * It extends WX-ID-REF's findings rather than emitting independent ones.
 * WX-ID-REF-MEMBER refines the `members` array already populated by WX-ID-REF.
 *
 * Superseded by: M2
 */

import type { Rule } from '../types.js';

export const WX_ID_REF_MEMBER: Rule = {
  id: 'WX-ID-REF-MEMBER',
  description: '[STUB — full implementation in M2] Extended member chain on $$() refs.',
  version: '0.0.0',
  kind: 'id',
  milestone: 'M2',
  dependencies: ['WX-ID-REF'],
  visitor: () => [],
};
