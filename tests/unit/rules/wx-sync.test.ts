import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string) {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/sync-test.js', source },
    { filePath: 'src/sync-test.js', source, ast: result.ast },
  );
}

describe('WX-SYNC', () => {
  describe('positive cases', () => {
    it('detects collection.sync(target) call', () => {
      const findings = runOn(`collection.sync(otherCollection);`);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      expect(syncFindings).toHaveLength(1);
      expect(syncFindings[0].data).toMatchObject({
        sourceId: 'collection',
        targetId: 'otherCollection',
      });
      expect(syncFindings[0].confidence).toBe('high');
    });

    it('detects view.sync(collection) call', () => {
      const findings = runOn(`grid.sync(dataCollection);`);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      expect(syncFindings).toHaveLength(1);
      expect(syncFindings[0].data).toMatchObject({
        sourceId: 'grid',
        targetId: 'dataCollection',
      });
    });

    it('captures hasFilter when filter function present', () => {
      const findings = runOn(`collection.sync(other, function(item) { return item.active; });`);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      expect(syncFindings[0].data).toMatchObject({ hasFilter: true });
    });

    it('handles sync without filter', () => {
      const findings = runOn(`collection.sync(other);`);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      expect(syncFindings[0].data).toMatchObject({ hasFilter: false });
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated method calls', () => {
      const findings = runOn(`object.someMethod(arg);`);
      expect(findings.filter((f) => f.rule === 'WX-SYNC')).toHaveLength(0);
    });

    it('does not fire on bind calls (different rule)', () => {
      const findings = runOn(`form.bind(dtable);`);
      // Should be WX-BIND, not WX-SYNC
      expect(findings.filter((f) => f.rule === 'WX-SYNC')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles multiple sync calls in one file', () => {
      const findings = runOn(`
        collection1.sync(collection2);
        grid.sync(collection1);
        tree.sync(collection2);
      `);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      expect(syncFindings.length).toBe(3);
    });

    it('finding IDs are unique per sync call', () => {
      const findings = runOn(`
        a.sync(b);
        c.sync(d);
      `);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      const ids = syncFindings.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('handles sync with variable as target', () => {
      const findings = runOn(`data.sync(targetVar);`);
      const syncFindings = findings.filter((f) => f.rule === 'WX-SYNC');
      expect(syncFindings[0].data).toMatchObject({
        sourceId: 'data',
        targetId: 'targetVar',
      });
    });
  });
});
