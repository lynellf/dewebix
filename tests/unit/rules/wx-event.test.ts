import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/view.js', source },
    { filePath: 'src/view.js', source, ast: result.ast },
  );
}

describe('WX-EVENT', () => {
  describe('positive cases', () => {
    it('detects on: { onItemClick() {} }', () => {
      const findings = runOnSource(`var cfg = ({ view: 'button', on: { onItemClick() { alert(1); } } });`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-EVENT');
      expect(findings[0].data).toMatchObject({ eventName: 'onItemClick', handlerName: 'onItemClick' });
    });

    it('detects multiple handlers', () => {
      const findings = runOnSource(`
        var cfg = ({
          view: 'list',
          on: {
            onAfterSelect(id) { },
            onItemClick() { }
          }
        });
      `);
      const eventFindings = findings.filter((f) => f.rule === 'WX-EVENT');
      expect(eventFindings.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain object', () => {
      const findings = runOnSource(`const x = ({ onClick() {} });`);
      expect(findings.filter((f) => f.rule === 'WX-EVENT')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `var cfg = ({ on: { onItemClick() {} } });`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
