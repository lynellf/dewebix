import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string) {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/bind-test.js', source },
    { filePath: 'src/bind-test.js', source, ast: result.ast },
  );
}

describe('WX-BIND', () => {
  describe('positive cases', () => {
    it('detects form.bind(dtable) call', () => {
      const findings = runOn(`form.bind(dtable);`);
      const bindFindings = findings.filter((f) => f.rule === 'WX-BIND');
      expect(bindFindings).toHaveLength(1);
      expect(bindFindings[0].data).toMatchObject({
        masterId: 'form',
        slaveId: 'dtable',
      });
      expect(bindFindings[0].confidence).toBe('high');
    });

    it('detects widget.bind(target) call', () => {
      const findings = runOn(`widget.bind(targetWidget);`);
      const bindFindings = findings.filter((f) => f.rule === 'WX-BIND');
      expect(bindFindings).toHaveLength(1);
      expect(bindFindings[0].data).toMatchObject({
        masterId: 'widget',
        slaveId: 'targetWidget',
      });
    });

    it('detects this.bind(target) call', () => {
      const findings = runOn(`this.bind(otherWidget);`);
      const bindFindings = findings.filter((f) => f.rule === 'WX-BIND');
      expect(bindFindings).toHaveLength(1);
      expect(bindFindings[0].data).toMatchObject({
        masterId: undefined,
        slaveId: 'otherWidget',
      });
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated method calls', () => {
      const findings = runOn(`object.someMethod(arg);`);
      expect(findings.filter((f) => f.rule === 'WX-BIND')).toHaveLength(0);
    });

    it('does not fire on sync calls (different rule)', () => {
      const findings = runOn(`collection.sync(other);`);
      // Should be WX-SYNC, not WX-BIND
      expect(findings.filter((f) => f.rule === 'WX-BIND')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles multiple bind calls in one file', () => {
      const findings = runOn(`
        form1.bind(grid1);
        form2.bind(grid2);
        this.bind(otherWidget);
      `);
      const bindFindings = findings.filter((f) => f.rule === 'WX-BIND');
      expect(bindFindings.length).toBe(3);
    });

    it('finding IDs are unique per bind call', () => {
      const findings = runOn(`
        a.bind(b);
        c.bind(d);
      `);
      const bindFindings = findings.filter((f) => f.rule === 'WX-BIND');
      const ids = bindFindings.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('handles bind with variable as slave', () => {
      const findings = runOn(`form.bind(targetVar);`);
      const bindFindings = findings.filter((f) => f.rule === 'WX-BIND');
      expect(bindFindings[0].data).toMatchObject({
        masterId: 'form',
        slaveId: 'targetVar',
      });
    });
  });
});
