import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string) {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/dataprocessor.js', source },
    { filePath: 'src/dataprocessor.js', source, ast: result.ast },
  );
}

describe('WX-DP', () => {
  describe('positive cases', () => {
    it('detects webix.dp function call', () => {
      const findings = runOn(`webix.dp('gridId');`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings).toHaveLength(1);
      expect(dpFindings[0].data).toMatchObject({
        type: 'function-call',
        targetId: 'gridId',
      });
      expect(dpFindings[0].confidence).toBe('high');
    });

    it('detects webix.dp with widget id string', () => {
      const findings = runOn(`const dp = webix.dp('ordersGrid');`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings).toHaveLength(1);
      expect(dpFindings[0].data).toMatchObject({ targetId: 'ordersGrid' });
    });

    it('detects webix.dp with variable argument', () => {
      const findings = runOn(`webix.dp(targetWidget);`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings).toHaveLength(1);
      expect(dpFindings[0].data).toMatchObject({ targetId: 'targetWidget' });
    });

    it('captures url from dp config', () => {
      const findings = runOn(`webix.dp('grid', { url: '/api/save' });`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings).toHaveLength(1);
      expect(dpFindings[0].data).toMatchObject({ url: '/api/save' });
    });

    it('captures master from dp config', () => {
      const findings = runOn(`webix.dp('grid', { master: 'formId' });`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings[0].data).toMatchObject({ master: 'formId' });
    });

    it('detects new webix.DataProcessor constructor', () => {
      const findings = runOn(`const dp = new webix.DataProcessor({ url: '/api/save' });`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings).toHaveLength(1);
      expect(dpFindings[0].data).toMatchObject({
        type: 'constructor',
        url: '/api/save',
      });
    });

    it('infers operations from config', () => {
      const findings = runOn(`webix.dp('grid', { url: '/api', autoupdate: true });`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings[0].data).toMatchObject({
        operations: expect.arrayContaining(['update']),
      });
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated function calls', () => {
      const findings = runOn(`someFunction('arg');`);
      expect(findings.filter((f) => f.rule === 'WX-DP')).toHaveLength(0);
    });

    it('does not fire on unrelated new expressions', () => {
      const findings = runOn(`const x = new Something();`);
      expect(findings.filter((f) => f.rule === 'WX-DP')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles multiple DataProcessors in one file', () => {
      const findings = runOn(`
        const dp1 = webix.dp('grid1');
        const dp2 = new webix.DataProcessor({ url: '/api/2' });
        const dp3 = webix.dp('grid3', { url: '/api/3' });
      `);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings.length).toBe(3);
    });

    it('finding IDs are unique per DataProcessor', () => {
      const findings = runOn(`
        webix.dp('grid1');
        webix.dp('grid2');
      `);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      const ids = dpFindings.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('handles dp call without config', () => {
      const findings = runOn(`webix.dp('grid');`);
      const dpFindings = findings.filter((f) => f.rule === 'WX-DP');
      expect(dpFindings).toHaveLength(1);
    });
  });
});
