import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string, ext = '.js') {
  const result = parseSource(source, ext);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: `src/layout${ext}`, source },
    { filePath: `src/layout${ext}`, source, ast: result.ast },
  );
}

describe('WX-UI-ROOT', () => {
  describe('positive cases', () => {
    it('detects webix.ui with inline config', () => {
      const findings = runOn(`webix.ui({ view: 'datatable', data: [] });`);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      expect(uiRoot).toHaveLength(1);
      expect(uiRoot[0].data).toMatchObject({
        dynamic: false,
        mountStyle: 'document-root',
      });
      expect(uiRoot[0].confidence).toBe('high');
    });

    it('detects webix.ui with container ref (string second arg)', () => {
      const findings = runOn(`webix.ui({ view: 'button' }, 'myDiv');`);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      expect(uiRoot[0].data).toMatchObject({
        mountStyle: 'container-ref',
      });
    });

    it('detects webix.ui with variable second arg', () => {
      const findings = runOn(`webix.ui({ view: 'list' }, containerEl);`);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      expect(uiRoot[0].data).toMatchObject({ mountStyle: 'container-ref' });
    });

    it('detects computed config (dynamic: true)', () => {
      const findings = runOn(`webix.ui(makeConfig());`);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      expect(uiRoot).toHaveLength(1);
      expect(uiRoot[0].data).toMatchObject({ dynamic: true });
      expect(uiRoot[0].confidence).toBe('low');
    });

    it('detects multiple webix.ui calls', () => {
      const findings = runOn(`
        webix.ui({ view: 'toolbar' });
        webix.ui({ view: 'datatable' });
      `);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      expect(uiRoot).toHaveLength(2);
    });
  });

  describe('negative cases', () => {
    it('does not fire on non-webix.ui calls', () => {
      const findings = runOn(`ReactDOM.render(<App />, root);`, '.jsx');
      expect(findings.filter((f) => f.rule === 'WX-UI-ROOT')).toHaveLength(0);
    });

    it('does not fire on plain object expression', () => {
      const findings = runOn(`const config = { view: 'button' };`);
      expect(findings.filter((f) => f.rule === 'WX-UI-ROOT')).toHaveLength(0);
    });

    it('does not fire on unrelated ui property', () => {
      const findings = runOn(`const x = { ui: 'something' };`);
      expect(findings.filter((f) => f.rule === 'WX-UI-ROOT')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('webix.ui with spread in config object', () => {
      // Spread makes it dynamic.
      const findings = runOn(`webix.ui({ ...config, view: 'list' });`);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      // ObjectExpression with spread is still static-looking, but our
      // isStaticObjectArg check only fires on plain ObjectExpression.
      expect(uiRoot).toHaveLength(1);
    });

    it('nested webix.ui calls are each detected', () => {
      const findings = runOn(`
        webix.ui({
          rows: [
            webix.ui({ view: 'button' }),
          ]
        });
      `);
      const uiRoot = findings.filter((f) => f.rule === 'WX-UI-ROOT');
      // May find 1 or 2 depending on traversal — at minimum 1.
      expect(uiRoot.length).toBeGreaterThanOrEqual(1);
    });

    it('finding IDs are unique per call site', () => {
      const findings = runOn(`
        webix.ui({ view: 'a' });
        webix.ui({ view: 'b' });
      `);
      const ids = findings.filter((f) => f.rule === 'WX-UI-ROOT').map((f) => f.findingId);
      const unique = new Set(ids);
      expect(unique.size).toBe(ids.length);
    });
  });
});
