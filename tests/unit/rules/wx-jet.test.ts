import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOn(source: string, filename = 'src/jet-test.js') {
  const result = parseSource(source, filename.endsWith('.jsx') ? '.jsx' : '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: filename, source },
    { filePath: filename, source, ast: result.ast },
  );
}

describe('WX-JET', () => {
  describe('JetView class detection', () => {
    it('detects class extending JetView', () => {
      const findings = runOn(`
        class OrdersView extends JetView {
          config() {
            return { view: 'datatable' };
          }
        }
      `, 'src/views/OrdersView.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings).toHaveLength(1);
      expect(jetFindings[0].data).toMatchObject({
        className: 'OrdersView',
        extendsClass: 'JetView',
      });
      expect(jetFindings[0].confidence).toBe('high');
    });

    it('detects class extending webix.jet.JetView', () => {
      const findings = runOn(`
        class DataView extends webix.jet.JetView {
          init() {
            this._data = [];
          }
        }
      `, 'src/views/DataView.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings).toHaveLength(1);
      expect(jetFindings[0].data).toMatchObject({
        className: 'DataView',
        extendsClass: 'webix.jet.JetView',
      });
    });

    it('captures Jet lifecycle methods', () => {
      const findings = runOn(`
        class MyView extends JetView {
          config() { return {}; }
          init() { }
          ready() { }
          urlChange() { }
        }
      `, 'src/views/MyView.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings[0].data).toMatchObject({
        lifecycleMethods: expect.arrayContaining(['config', 'init', 'ready', 'urlChange']),
      });
    });

    it('handles anonymous JetView class', () => {
      const findings = runOn(`
        const MyView = class extends JetView {
          config() { return {}; }
        };
      `, 'src/views/MyView.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings).toHaveLength(1);
      expect(jetFindings[0].data).toMatchObject({
        className: 'AnonymousJetView',
        extendsClass: 'JetView',
      });
    });
  });

  describe('Jet import detection', () => {
    it('detects webix-jet import', () => {
      const findings = runOn(`import { JetView } from 'webix-jet';`, 'src/app.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings).toHaveLength(1);
      expect(jetFindings[0].data).toMatchObject({
        importSource: 'webix-jet',
        imports: ['JetView'],
      });
    });

    it('detects alternative webix-jet import', () => {
      const findings = runOn(`import { JetView, LinkRouter } from '@x-jet/webix-jet';`, 'src/app.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings).toHaveLength(1);
      expect(jetFindings[0].data).toMatchObject({
        importSource: '@x-jet/webix-jet',
        imports: ['JetView', 'LinkRouter'],
      });
    });

    it('does not detect non-jet imports', () => {
      const findings = runOn(`import { Component } from 'react';`, 'src/app.jsx');
      expect(findings.filter((f) => f.rule === 'WX-JET')).toHaveLength(0);
    });
  });

  describe('Jet route detection', () => {
    it('detects this.jet() route pattern', () => {
      const findings = runOn(`
        class MyView extends JetView {
          config() {
            return { view: 'form', url: this.jet('/details') };
          }
        }
      `, 'src/views/MyView.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      const routeFindings = jetFindings.filter((f) => f.data?.['type'] === 'route');
      expect(routeFindings.length).toBeGreaterThanOrEqual(1);
      expect(routeFindings.find((f) => f.data?.['routePath'])?.data).toMatchObject({
        routePath: '/details',
      });
    });
  });

  describe('negative cases', () => {
    it('does not fire on regular React components', () => {
      const findings = runOn(`
        class MyComponent extends React.Component {
          render() {
            return <div>Hello</div>;
          }
        }
      `, 'src/components/MyComponent.jsx');
      expect(findings.filter((f) => f.rule === 'WX-JET')).toHaveLength(0);
    });

    it('does not fire on regular class extending other classes', () => {
      const findings = runOn(`
        class MyClass extends BaseClass {
          method() {}
        }
      `);
      expect(findings.filter((f) => f.rule === 'WX-JET')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles multiple Jet classes in one file', () => {
      const findings = runOn(`
        class View1 extends JetView { config() { return {}; } }
        class View2 extends JetView { config() { return {}; } }
      `, 'src/views/views.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      expect(jetFindings.length).toBe(2);
    });

    it('finding IDs are unique per Jet entity', () => {
      const findings = runOn(`
        import { JetView } from 'webix-jet';
        class A extends JetView { config() { return {}; } }
        class B extends JetView { config() { return {}; } }
      `, 'src/views/Views.js');
      const jetFindings = findings.filter((f) => f.rule === 'WX-JET');
      const ids = jetFindings.map((f) => f.findingId);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });
});
