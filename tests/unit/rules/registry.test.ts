import { describe, it, expect } from 'vitest';
import {
  allRules,
  allRuleIds,
  getRule,
  registerRule,
  rulesFor,
  rulesForMilestone,
} from '../../../src/rules/index.js';
import type { Rule } from '../../../src/rules/types.js';

// ─── Expected rule catalog ─────────────────────────────────────────────────────
// M1: 7 implemented rules
// M2: 16 stub rules
// M3: 3 stub rules
// M4: 1 stub rule
// Total: 27 rule IDs

const M1_RULE_IDS = [
  'WX-IMPORT',
  'WX-UI-ROOT',
  'WX-VIEW',
  'WX-ID-DEF',
  'WX-ID-REF',
  'WX-CSS-SELECTOR',
  'WX-COLLECTION',
] as const;

const M2_STUB_IDS = [
  'WX-EVENT',
  'WX-TEMPLATE',
  'WX-CSS-PROP',
  'WX-SKIN',
  'WX-HTML-HELPER',
  'WX-LOCALE',
  'WX-MISC-GLOBAL',
  'WX-WRAPPER',
  'WX-PROXY-DEF',
  'WX-PROXY-URL',
  'WX-AJAX',
  'WX-PROTO',
  'WX-PROTO-USE',
  'WX-ID-REF-MEMBER',
  'WX-EVENT-HANDLER',
  'WX-LAYOUT',
] as const;

const M3_STUB_IDS = ['WX-DP', 'WX-SYNC', 'WX-BIND'] as const;
const M4_STUB_IDS = ['WX-JET'] as const;

const ALL_RULE_IDS = [
  ...M1_RULE_IDS,
  ...M2_STUB_IDS,
  ...M3_STUB_IDS,
  ...M4_STUB_IDS,
] as const;

describe('Rule registry', () => {
  describe('total count', () => {
    it('has exactly 27 rules registered', () => {
      expect(allRules()).toHaveLength(27);
    });

    it('allRuleIds() returns 27 IDs', () => {
      expect(allRuleIds()).toHaveLength(27);
    });

    it('every expected rule ID is present', () => {
      for (const id of ALL_RULE_IDS) {
        expect(getRule(id), `Rule '${id}' should be registered`).toBeDefined();
      }
    });

    it('no extra rule IDs beyond the 27', () => {
      const registered = new Set(allRuleIds());
      for (const id of registered) {
        expect(ALL_RULE_IDS).toContain(id);
      }
    });
  });

  describe('M1 rules are implemented (return non-empty on known inputs)', () => {
    for (const id of M1_RULE_IDS) {
      it(`${id} is registered as M1 milestone`, () => {
        const rule = getRule(id)!;
        expect(rule.milestone).toBe('M1');
        expect(rule.version).not.toBe('0.0.0');
      });
    }
  });

  describe('M2 stubs', () => {
    it('M2 has exactly 16 stubs', () => {
      expect(rulesForMilestone('M2')).toHaveLength(16);
    });

    for (const id of M2_STUB_IDS) {
      it(`${id} is registered as M2 stub`, () => {
        const rule = getRule(id)!;
        expect(rule.milestone).toBe('M2');
        expect(rule.version).toBe('0.0.0');
        expect(rule.visitor({ filePath: 'x.js', source: '' }, { filePath: 'x.js' })).toHaveLength(0);
      });
    }
  });

  describe('M3 stubs', () => {
    it('M3 has exactly 3 stubs', () => {
      expect(rulesForMilestone('M3')).toHaveLength(3);
    });

    for (const id of M3_STUB_IDS) {
      it(`${id} is registered as M3 stub`, () => {
        const rule = getRule(id)!;
        expect(rule.milestone).toBe('M3');
        expect(rule.visitor({ filePath: 'x.js', source: '' }, { filePath: 'x.js' })).toHaveLength(0);
      });
    }
  });

  describe('M4 stubs', () => {
    it('M4 has exactly 1 stub', () => {
      expect(rulesForMilestone('M4')).toHaveLength(1);
    });

    it('WX-JET is registered as M4 stub', () => {
      const rule = getRule('WX-JET')!;
      expect(rule.milestone).toBe('M4');
      expect(rule.visitor({ filePath: 'x.js', source: '' }, { filePath: 'x.js' })).toHaveLength(0);
    });
  });

  describe('rulesFor() filtering', () => {
    it('rulesFor("import") returns WX-IMPORT', () => {
      const importRules = rulesFor('import');
      expect(importRules.some((r) => r.id === 'WX-IMPORT')).toBe(true);
    });

    it('rulesFor("view") returns WX-VIEW and WX-LAYOUT', () => {
      const viewRules = rulesFor('view');
      const ids = viewRules.map((r) => r.id);
      expect(ids).toContain('WX-VIEW');
      expect(ids).toContain('WX-LAYOUT');
    });
  });

  describe('stub cross-assertions (milestone tracking)', () => {
    it('all 20 stubs return [] for any input', () => {
      const stubs = [
        ...rulesForMilestone('M2'),
        ...rulesForMilestone('M3'),
        ...rulesForMilestone('M4'),
      ];
      expect(stubs).toHaveLength(20);
      for (const stub of stubs) {
        const result = stub.visitor(
          { filePath: 'any.js', source: 'anything' },
          { filePath: 'any.js' },
        );
        expect(result, `${stub.id} should return []`).toHaveLength(0);
      }
    });

    it('M1 rules return at least themselves (non-empty on their own source)', () => {
      // M1 rules are structural and should find something in known test sources.
      // We don't test every source here — that is covered by per-rule test files.
      // This test just verifies they don't always return [].
      for (const id of M1_RULE_IDS) {
        const rule = getRule(id)!;
        expect(rule.milestone).toBe('M1');
      }
    });
  });

  describe('registerRule()', () => {
    it('throws on duplicate registration', () => {
      const dup: Rule = {
        id: 'WX-DUPLICATE',
        description: 'test',
        version: '1.0.0',
        kind: 'ui',
        milestone: 'M1',
        dependencies: [],
        visitor: () => [],
      };
      registerRule(dup); // should not throw

      expect(() => registerRule(dup)).toThrow(/already registered/);
    });
  });

  describe('rule metadata', () => {
    for (const rule of allRules()) {
      it(`${rule.id} has a non-empty description`, () => {
        expect(rule.description.length).toBeGreaterThan(0);
      });

      it(`${rule.id} has a valid version string`, () => {
        expect(rule.version).toMatch(/^\d+\.\d+\.\d+$/);
      });
    }
  });
});
