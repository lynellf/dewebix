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

describe('WX-LAYOUT', () => {
  describe('positive cases', () => {
    it('detects rows: [...]', () => {
      const findings = runOnSource(`var cfg = ({ rows: [{ view: 'list' }, { view: 'form' }] });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-LAYOUT');
      expect(findings[0].data).toMatchObject({ layoutType: 'rows', childCount: 2 });
    });

    it('detects cols: [...]', () => {
      const findings = runOnSource(`var cfg = ({ cols: [{ view: 'list' }] });`);
      expect(findings.some((f) => f.rule === 'WX-LAYOUT' && f.data?.layoutType === 'cols')).toBe(true);
    });

    it('detects body: { ... }', () => {
      const findings = runOnSource(`var cfg = ({ body: { view: 'list' } });`);
      expect(findings.some((f) => f.rule === 'WX-LAYOUT' && f.data?.layoutType === 'body')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain object', () => {
      const findings = runOnSource(`const x = ({ foo: [1, 2] });`);
      expect(findings.filter((f) => f.rule === 'WX-LAYOUT')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `var cfg = ({ rows: [{ view: 'list' }] });`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
