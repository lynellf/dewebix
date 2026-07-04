import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string) {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/collections.js', source },
    { filePath: 'src/collections.js', source, ast: result.ast },
  );
}

describe('WX-COLLECTION', () => {
  describe('positive cases', () => {
    it('detects webix.DataCollection', () => {
      const findings = runOn(`const orders = new webix.DataCollection();`);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      expect(colls).toHaveLength(1);
      expect(colls[0].data).toMatchObject({ kind: 'datacollection' });
      expect(colls[0].data).toMatchObject({ variableName: 'orders' });
      expect(colls[0].confidence).toBe('high');
    });

    it('detects webix.TreeCollection', () => {
      const findings = runOn(`const tree = new webix.TreeCollection();`);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      expect(colls).toHaveLength(1);
      expect(colls[0].data).toMatchObject({ kind: 'treecollection' });
    });

    it('captures url from config', () => {
      const findings = runOn(`const dc = new webix.DataCollection({ url: '/api/orders' });`);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      expect(colls[0].data).toMatchObject({ url: '/api/orders' });
    });

    it('captures proxy from config', () => {
      const findings = runOn(`const dc = new webix.DataCollection({ proxy: 'custom' });`);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      expect(colls[0].data).toMatchObject({ proxy: 'custom' });
    });

    it('entityId uses variable name when assigned', () => {
      const findings = runOn(`const orders = new webix.DataCollection();`);
      expect(findings[0]?.entityId).toBe('orders');
    });

    it('falls back to collection:datacollection when no variable', () => {
      const findings = runOn(`new webix.DataCollection({ url: '/data' });`);
      expect(findings[0]?.entityId).toMatch(/^collection:/);
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated new expressions', () => {
      const findings = runOn(`const arr = new Array();`);
      expect(findings.filter((f) => f.rule === 'WX-COLLECTION')).toHaveLength(0);
    });

    it('does not fire on webix.array (not a collection)', () => {
      const findings = runOn(`const a = new webix.array();`);
      // 'array' is not DataCollection or TreeCollection.
      expect(findings.filter((f) => f.rule === 'WX-COLLECTION')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles multiple collections in one file', () => {
      const findings = runOn(`
        const a = new webix.DataCollection();
        const b = new webix.TreeCollection();
        const c = new webix.DataCollection({ url: '/c' });
      `);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      expect(colls.length).toBe(3);
      const kinds = colls.map((f) => f.data?.kind);
      expect(kinds).toContain('datacollection');
      expect(kinds).toContain('treecollection');
    });

    it('finding IDs are unique per collection', () => {
      const findings = runOn(`
        const a = new webix.DataCollection();
        const b = new webix.DataCollection();
      `);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      const ids = colls.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('handles collection with no config object', () => {
      const findings = runOn(`new webix.DataCollection();`);
      const colls = findings.filter((f) => f.rule === 'WX-COLLECTION');
      expect(colls).toHaveLength(1);
    });
  });
});
