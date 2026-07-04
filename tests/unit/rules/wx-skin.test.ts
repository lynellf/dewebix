import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/boot.js', source },
    { filePath: 'src/boot.js', source, ast: result.ast },
  );
}

describe('WX-SKIN', () => {
  describe('positive cases', () => {
    it('detects webix.skin.set()', () => {
      const findings = runOnSource(`webix.skin.set('material');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-SKIN');
      expect(findings[0].data).toMatchObject({ skinName: 'material', kind: 'api' });
    });

    it('detects webix.skin(name) form', () => {
      const findings = runOnSource(`webix.skin('compact');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ skinName: 'compact', kind: 'api' });
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated webix calls', () => {
      const findings = runOnSource(`webix.ui({ view: 'list' });`);
      expect(findings.filter((f) => f.rule === 'WX-SKIN')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.skin.set('material');`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
