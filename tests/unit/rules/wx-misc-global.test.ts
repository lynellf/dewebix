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

describe('WX-MISC-GLOBAL', () => {
  describe('positive cases', () => {
    it('detects webix.ready()', () => {
      const findings = runOnSource(`webix.ready(() => { render(); });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-MISC-GLOBAL');
      expect(findings[0].data).toMatchObject({ method: 'ready' });
    });

    it('detects webix.message()', () => {
      const findings = runOnSource(`webix.message('Done!');`);
      expect(findings.some((f) => f.rule === 'WX-MISC-GLOBAL' && f.data?.method === 'message')).toBe(true);
    });

    it('detects webix.message.error()', () => {
      const findings = runOnSource(`webix.message.error('Oops');`);
      expect(findings.some((f) => f.rule === 'WX-MISC-GLOBAL' && f.data?.method === 'message.error')).toBe(true);
    });

    it('detects webix.alert()', () => {
      const findings = runOnSource(`webix.alert('Warning');`);
      expect(findings.some((f) => f.rule === 'WX-MISC-GLOBAL' && f.data?.method === 'alert')).toBe(true);
    });

    it('detects webix.confirm()', () => {
      const findings = runOnSource(`webix.confirm('Continue?');`);
      expect(findings.some((f) => f.rule === 'WX-MISC-GLOBAL' && f.data?.method === 'confirm')).toBe(true);
    });

    it('detects webix.plugin()', () => {
      const findings = runOnSource(`webix.plugin(MyPlugin);`);
      expect(findings.some((f) => f.rule === 'WX-MISC-GLOBAL' && f.data?.method === 'plugin')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on webix.ui', () => {
      const findings = runOnSource(`webix.ui({ view: 'list' });`);
      expect(findings.filter((f) => f.rule === 'WX-MISC-GLOBAL')).toHaveLength(0);
    });

    it('does not fire on unrelated calls', () => {
      const findings = runOnSource(`console.log('hi');`);
      expect(findings.filter((f) => f.rule === 'WX-MISC-GLOBAL')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.ready(() => {});`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
