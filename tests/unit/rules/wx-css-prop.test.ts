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

describe('WX-CSS-PROP', () => {
  describe('positive cases', () => {
    it('detects webix_dark skin constant', () => {
      const findings = runOnSource(`var cfg = ({ css: 'webix_dark' });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-CSS-PROP');
      expect(findings[0].data).toMatchObject({ skinName: 'webix_dark', context: 'inline' });
    });

    it('detects multiple webix_ constants in css string', () => {
      const findings = runOnSource(`var cfg = ({ css: 'webix_dark webix_contrast' });`);
      const cssFindings = findings.filter((f) => f.rule === 'WX-CSS-PROP');
      expect(cssFindings.length).toBeGreaterThanOrEqual(2);
    });

    it('detects css object form', () => {
      const findings = runOnSource(`var cfg = ({ css: { background: 'red' } });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ context: 'config' });
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain css class name', () => {
      const findings = runOnSource(`var cfg = ({ css: 'my-component' });`);
      expect(findings.filter((f) => f.rule === 'WX-CSS-PROP')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `var cfg = ({ css: 'webix_dark' });`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
