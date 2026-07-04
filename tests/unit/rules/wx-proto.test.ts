import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/proto.js', source },
    { filePath: 'src/proto.js', source, ast: result.ast },
  );
}

describe('WX-PROTO', () => {
  describe('positive cases', () => {
    it('detects webix.proto with $name', () => {
      const findings = runOnSource(`
        webix.proto({
          $name: 'MyWidget',
          view: 'list'
        });
      `);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-PROTO');
      expect(findings[0].data).toMatchObject({ name: 'MyWidget', kind: 'proto' });
    });

    it('detects webix.protoUI', () => {
      const findings = runOnSource(`
        webix.protoUI({
          $name: 'MyComponent',
          view: 'template'
        });
      `);
      expect(findings.some((f) => f.rule === 'WX-PROTO' && f.data?.kind === 'protoUI')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain webix.ui()', () => {
      const findings = runOnSource(`webix.ui({ view: 'list' });`);
      expect(findings.filter((f) => f.rule === 'WX-PROTO')).toHaveLength(0);
    });

    it('does not fire on unrelated call', () => {
      const findings = runOnSource(`SomeLib.create({ view: 'list' });`);
      expect(findings.filter((f) => f.rule === 'WX-PROTO')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `webix.proto({ $name: 'Foo' });`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
