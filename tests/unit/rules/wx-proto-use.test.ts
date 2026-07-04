import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string, scratch?: Map<string, unknown>): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');
  return runRulesOnSource(
    { filePath: 'src/view.js', source },
    { filePath: 'src/view.js', source, ast: result.ast, scratch },
  );
}

describe('WX-PROTO-USE', () => {
  describe('positive cases', () => {
    it('emits when proto registry scratch is present and view matches', () => {
      const scratch = new Map();
      scratch.set('wx-proto:registry', new Map([['MyWidget', { name: 'MyWidget', kind: 'proto', spanStart: 0, spanEnd: 10 }]]));
      const findings = runOnSource(`var cfg = ({ view: 'MyWidget' });`, scratch);
      expect(findings.some((f) => f.rule === 'WX-PROTO-USE' && f.data?.protoName === 'MyWidget')).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('returns empty when no scratch', () => {
      const findings = runOnSource(`var cfg = ({ view: 'MyWidget' });`, new Map());
      expect(findings.filter((f) => f.rule === 'WX-PROTO-USE')).toHaveLength(0);
    });

    it('does not fire for unknown proto name', () => {
      const scratch = new Map();
      scratch.set('wx-proto:registry', new Map([['OtherWidget', { name: 'OtherWidget', kind: 'proto', spanStart: 0, spanEnd: 10 }]]));
      const findings = runOnSource(`var cfg = ({ view: 'MyWidget' });`, scratch);
      expect(findings.filter((f) => f.rule === 'WX-PROTO-USE')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles empty source', () => {
      const result = parseSource('', '.js');
      expect(result.ok).toBe(true);
      const findings = runRulesOnSource(
        { filePath: 'src/empty.js', source: '' },
        { filePath: 'src/empty.js', source: '', ast: result.ast },
      );
      expect(findings.filter((f) => f.rule === 'WX-PROTO-USE')).toHaveLength(0);
    });
  });
});
