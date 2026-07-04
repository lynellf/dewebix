import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/i18n.js', source },
    { filePath: 'src/i18n.js', source, ast: result.ast },
  );
}

describe('WX-LOCALE', () => {
  describe('positive cases', () => {
    it('detects webix.i18n.setLocale()', () => {
      const findings = runOnSource(`webix.i18n.setLocale('en-US');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-LOCALE');
      expect(findings[0].data).toMatchObject({ method: 'setLocale', locale: 'en-US' });
    });

    it('detects webix.Date.parseDateFormat()', () => {
      const findings = runOnSource(`webix.Date.parseDateFormat(str);`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ method: 'Date.parseDateFormat' });
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated calls', () => {
      const findings = runOnSource(`webix.ui({ view: 'list' });`);
      expect(findings.filter((f) => f.rule === 'WX-LOCALE')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.i18n.setLocale('en-US');`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
