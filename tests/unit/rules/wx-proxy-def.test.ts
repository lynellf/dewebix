import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/proxies.js', source },
    { filePath: 'src/proxies.js', source, ast: result.ast },
  );
}

describe('WX-PROXY-DEF', () => {
  describe('positive cases', () => {
    it('detects webix.proxy.<name> = { $proxy: true }', () => {
      const findings = runOnSource(`webix.proxy.cachedRest = { $proxy: true };`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-PROXY-DEF');
      expect(findings[0].data).toMatchObject({
        name: 'cachedRest',
        hasLoad: false,
        hasSave: false,
        hasResult: false,
      });
    });

    it('captures load/save/result function spans', () => {
      const findings = runOnSource(`
        webix.proxy.foo = {
          $proxy: true,
          load(view, params) { return params; },
          save(view, data) { return data; },
          result(data) { return data.items; }
        };
      `);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({
        hasLoad: true,
        hasSave: true,
        hasResult: true,
      });
      expect(typeof findings[0].data?.transformBody).toBe('string');
    });

    it('detects webix.proto with $proxy: true', () => {
      const findings = runOnSource(`
        webix.proto({
          $name: 'MyProxy',
          $proxy: true,
          load(view) { return view; }
        });
      `);
      expect(findings.some((f) => f.rule === 'WX-PROXY-DEF' && f.data?.name === 'MyProxy')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain object assignment', () => {
      const findings = runOnSource(`webix.proxy.foo = { bar: 1 };`);
      expect(findings.filter((f) => f.rule === 'WX-PROXY-DEF')).toHaveLength(0);
    });

    it('does not fire on unrelated webix.proxy name (no $proxy)', () => {
      const findings = runOnSource(`webix.proxy.other = { url: '/api' };`);
      expect(findings.filter((f) => f.rule === 'WX-PROXY-DEF')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.proxy.myProxy = { $proxy: true };`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });

    it('finding IDs follow expected format', () => {
      const findings = runOnSource(`webix.proxy.myProxy = { $proxy: true };`);
      expect(findings[0]?.findingId).toMatch(/^WX-PROXY-DEF:src\/proxies\.js:[a-f0-9]{8}$/);
    });
  });
});
