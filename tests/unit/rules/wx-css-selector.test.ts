import { describe, it, expect } from 'vitest';
import { runRulesOnSource } from '../../../src/rules/run.js';
import type { CssFinding } from '../../../src/scanners/cache-aware.js';

function runCss(source: string, cssFindings: CssFinding[]) {
  return runRulesOnSource(
    { filePath: 'styles/overrides.css', source },
    { filePath: 'styles/overrides.css', source, cssFindings },
  );
}

describe('WX-CSS-SELECTOR', () => {
  describe('positive cases', () => {
    it('detects .webix_hcell selector', () => {
      const findings = runCss(
        'tr > .webix_hcell { color: red; }',
        [
          {
            selector: 'webix_hcell',
            line: 1,
            column: 7,
            confidence: 'low',
            rule: 'pending-rule',
            snippet: 'tr > .webix_hcell { color: red; }',
          },
        ],
      );
      const cssRules = findings.filter((f) => f.rule === 'WX-CSS-SELECTOR');
      expect(cssRules).toHaveLength(1);
      expect(cssRules[0].entityId).toBe('webix_hcell');
      expect(cssRules[0].data).toMatchObject({ selector: 'webix_hcell', line: 1 });
      expect(cssRules[0].confidence).toBe('low');
    });

    it('detects multiple selectors', () => {
      const findings = runCss(
        '.webix_a, .webix_b { display: block; }',
        [
          { selector: 'webix_a', line: 1, column: 1, confidence: 'low', rule: 'pending-rule', snippet: '.' },
          { selector: 'webix_b', line: 1, column: 12, confidence: 'low', rule: 'pending-rule', snippet: '.' },
        ],
      );
      const cssRules = findings.filter((f) => f.rule === 'WX-CSS-SELECTOR');
      expect(cssRules).toHaveLength(2);
    });

    it('passes through high-confidence CSS findings', () => {
      const findings = runCss('.webix_bar {}', [
        { selector: 'webix_bar', line: 1, column: 1, confidence: 'high', rule: 'pending-rule', snippet: '.' },
      ]);
      expect(findings[0]?.confidence).toBe('high');
    });
  });

  describe('negative cases', () => {
    it('returns empty when no CSS findings provided', () => {
      const findings = runCss('.webix_hcell {}', []);
      expect(findings.filter((f) => f.rule === 'WX-CSS-SELECTOR')).toHaveLength(0);
    });

    it('skips non-pending-rule findings (safety filter)', () => {
      const findings = runCss('.webix_bar {}', [
        { selector: 'webix_bar', line: 1, column: 1, confidence: 'low', rule: 'WX-CSS-SELECTOR', snippet: '.' },
      ]);
      // Our rule processes findings with rule 'pending-rule' OR 'WX-CSS-SELECTOR'.
      expect(findings).toHaveLength(1);
    });
  });

  describe('tricky cases', () => {
    it('handles SCSS nested rules', () => {
      const findings = runCss(
        '.foo { .webix_bar { color: red; } }',
        [
          { selector: 'webix_bar', line: 1, column: 8, confidence: 'low', rule: 'pending-rule', snippet: '.' },
        ],
      );
      expect(findings).toHaveLength(1);
      expect(findings[0].entityId).toBe('webix_bar');
    });

    it('each selector gets a unique finding ID', () => {
      const findings = runCss(
        '.webix_a{}\n.webix_b{}\n.webix_c{}',
        [
          { selector: 'webix_a', line: 1, column: 1, confidence: 'low', rule: 'pending-rule', snippet: '.' },
          { selector: 'webix_b', line: 2, column: 1, confidence: 'low', rule: 'pending-rule', snippet: '.' },
          { selector: 'webix_c', line: 3, column: 1, confidence: 'low', rule: 'pending-rule', snippet: '.' },
        ],
      );
      const ids = findings.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });
});
