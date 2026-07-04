import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/view.js', source },
    { filePath: 'src/view.js', source, ast: result.ast },
  );
}

describe('WX-TEMPLATE', () => {
  describe('positive cases', () => {
    it('detects template with field placeholders', () => {
      const findings = runOnSource(`var x = ({ template: '{#commonNum#} items' });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-TEMPLATE');
      expect(findings[0].data).toMatchObject({
        templateBody: '{#commonNum#} items',
        fields: ['commonNum'],
      });
    });

    it('detects multiple fields', () => {
      const findings = runOnSource(`var x = ({ template: 'Total: {#sum#} / {#count#}' });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data?.fields).toContain('sum');
      expect(findings[0].data?.fields).toContain('count');
    });

    it('detects function template', () => {
      const findings = runOnSource(`var x = ({ template: function(obj) { return obj.name; } });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data?.isFunction).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain string without placeholders', () => {
      const findings = runOnSource(`var x = ({ template: 'hello world' });`);
      expect(findings.filter((f) => f.rule === 'WX-TEMPLATE')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `var x = ({ template: '{#name#}' });`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
