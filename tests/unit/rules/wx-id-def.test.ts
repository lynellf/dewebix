import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string, ext = '.js') {
  const result = parseSource(source, ext);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: `src/ids${ext}`, source },
    { filePath: `src/ids${ext}`, source, ast: result.ast },
  );
}

describe('WX-ID-DEF', () => {
  describe('positive cases', () => {
    it('detects id inside webix.ui call', () => {
      const findings = runOn(`webix.ui({ id: 'myGrid', view: 'datatable' });`);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      expect(idDefs).toHaveLength(1);
      expect(idDefs[0].entityId).toBe('myGrid');
      expect(idDefs[0].data).toMatchObject({ webixContext: 'ui-root' });
      expect(idDefs[0].confidence).toBe('high');
    });

    it('detects id inside nested view config', () => {
      const findings = runOn(`
        webix.ui({
          rows: [
            { id: 'toolbar1', view: 'toolbar' }
          ]
        });
      `);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      expect(idDefs.some((f) => f.entityId === 'toolbar1')).toBe(true);
    });

    it('detects id in DataCollection', () => {
      const findings = runOn(`const dc = new webix.DataCollection({ id: 'orders' });`);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      expect(idDefs.some((f) => f.entityId === 'orders')).toBe(true);
      expect(idDefs[0].data).toMatchObject({ webixContext: 'collection' });
    });

    it('captures view type of the enclosing config', () => {
      const findings = runOn(`webix.ui({ id: 'btn1', view: 'button' });`);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      expect(idDefs[0].data).toMatchObject({ viewType: 'button' });
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain JS object', () => {
      const findings = runOn(`const obj = { id: 'x' };`);
      expect(findings.filter((f) => f.rule === 'WX-ID-DEF')).toHaveLength(0);
    });

    it('does not fire on React component id prop', () => {
      const findings = runOn(`<Component id="myId" />`, '.jsx');
      expect(findings.filter((f) => f.rule === 'WX-ID-DEF')).toHaveLength(0);
    });

    it('does not fire on numeric id', () => {
      const findings = runOn(`webix.ui({ id: 123, view: 'button' });`);
      // StringLiteral check should reject numeric.
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      // The rule checks value.type === 'StringLiteral' — numeric Literal won't match.
      expect(idDefs).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles single-quoted id', () => {
      const findings = runOn(`webix.ui({ id: 'myId', view: 'button' });`);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      expect(idDefs).toHaveLength(1);
      expect(idDefs[0].entityId).toBe('myId');
    });

    it('multiple ids in one file', () => {
      const findings = runOn(`
        webix.ui({ id: 'a', view: 'button' });
        webix.ui({ id: 'b', view: 'list' });
        webix.ui({ id: 'c', view: 'datatable' });
      `);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      expect(idDefs.length).toBeGreaterThanOrEqual(3);
      const ids = idDefs.map((f) => f.entityId);
      expect(ids).toContain('a');
      expect(ids).toContain('b');
      expect(ids).toContain('c');
    });

    it('finding IDs are unique', () => {
      const findings = runOn(`
        webix.ui({ id: 'x', view: 'a' });
        webix.ui({ id: 'y', view: 'b' });
      `);
      const idDefs = findings.filter((f) => f.rule === 'WX-ID-DEF');
      const ids = idDefs.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });
});
