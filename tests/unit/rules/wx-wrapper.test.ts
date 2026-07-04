import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.jsx');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/Wrapper.jsx', source },
    { filePath: 'src/Wrapper.jsx', source, ast: result.ast },
  );
}

describe('WX-WRAPPER', () => {
  describe('positive cases', () => {
    it('fires on known wrapper name function', () => {
      const findings = runOnSource(`function WebixView() { return null; }`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-WRAPPER');
      expect(findings[0].data).toMatchObject({ componentName: 'WebixView' });
    });

    it('fires on useEffect with webix.ui mount pattern', () => {
      const findings = runOnSource(`
        function Component() {
          const ref = useRef(null);
          useEffect(() => webix.ui({ view: 'list' }, ref.current), []);
          return <div ref={ref} />;
        }
      `);
      expect(findings.some((f) => f.rule === 'WX-WRAPPER')).toBe(true);
    });

    it('fires on useImperativeHandle', () => {
      const findings = runOnSource(`
        import { useImperativeHandle } from 'react';
        function WebixWrapper() {
          useImperativeHandle(ref, () => ({ view: null }));
          return null;
        }
      `);
      expect(findings.some((f) => f.rule === 'WX-WRAPPER')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('does not fire on plain React component without webix', () => {
      const findings = runOnSource(`function App() { return <div>hello</div>; }`);
      expect(findings.filter((f) => f.rule === 'WX-WRAPPER')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('finding IDs are stable', () => {
      const src = `function WebixView() { return null; }`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
