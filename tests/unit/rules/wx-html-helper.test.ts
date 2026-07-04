import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/utils.js', source },
    { filePath: 'src/utils.js', source, ast: result.ast },
  );
}

describe('WX-HTML-HELPER', () => {
  describe('positive cases', () => {
    it('detects webix.html.add()', () => {
      const findings = runOnSource(`webix.html.add(el, 'myclass');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-HTML-HELPER');
      expect(findings[0].data).toMatchObject({ method: 'add' });
    });

    it('detects webix.html.remove()', () => {
      const findings = runOnSource(`webix.html.remove(node);`);
      expect(findings.some((f) => f.rule === 'WX-HTML-HELPER' && f.data?.method === 'remove')).toBe(true);
    });

    it('detects webix.html.getText()', () => {
      const findings = runOnSource(`webix.html.getText(node);`);
      expect(findings.some((f) => f.rule === 'WX-HTML-HELPER' && f.data?.method === 'getText')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated webix.html calls (non-existent)', () => {
      const findings = runOnSource(`const x = webix.ui({});`);
      expect(findings.filter((f) => f.rule === 'WX-HTML-HELPER')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.html.add(el, 'myclass');`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
