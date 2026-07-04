import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/api.js', source },
    { filePath: 'src/api.js', source, ast: result.ast },
  );
}

describe('WX-AJAX', () => {
  describe('positive cases', () => {
    it('detects webix.ajax().get()', () => {
      const findings = runOnSource(`webix.ajax().get('/api/items');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-AJAX');
      expect(findings[0].data).toMatchObject({ verb: 'GET', sync: false });
    });

    it('detects webix.ajax().post()', () => {
      const findings = runOnSource(`webix.ajax().post('/api/create', data);`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ verb: 'POST' });
    });

    it('detects webix.ajax().del()', () => {
      const findings = runOnSource(`webix.ajax().del('/api/1');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ verb: 'DEL' });
    });

    it('captures URL argument', () => {
      const findings = runOnSource(`webix.ajax().get('/api/users');`);
      expect(findings[0].data).toMatchObject({ url: '/api/users' });
    });
  });

  describe('negative cases', () => {
    it('does not fire on native fetch', () => {
      const findings = runOnSource(`fetch('/api/items');`);
      expect(findings.filter((f) => f.rule === 'WX-AJAX')).toHaveLength(0);
    });

    it('does not fire on unrelated webix calls', () => {
      const findings = runOnSource(`webix.ui({ view: 'list' });`);
      expect(findings.filter((f) => f.rule === 'WX-AJAX')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.ajax().get('/api/items');`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
