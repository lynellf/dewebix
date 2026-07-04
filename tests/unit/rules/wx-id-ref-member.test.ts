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

describe('WX-ID-REF-MEMBER', () => {
  describe('positive cases', () => {
    it('emits when WX-ID-REF scratch is present and member chain exists', () => {
      const scratch = new Map();
      scratch.set('wx-id-ref:refs', new Map([['orders', [{ id: 'orders', spanStart: 0, spanEnd: 12 }]]]));
      const findings = runOnSource(`$$('orders').config`, scratch);
      expect(findings.some((f) => f.rule === 'WX-ID-REF-MEMBER' && f.data?.members?.includes('config'))).toBe(true);
    });
  });

  describe('negative cases', () => {
    it('returns empty when no scratch', () => {
      const findings = runOnSource(`$$('orders').config`, new Map());
      expect(findings.filter((f) => f.rule === 'WX-ID-REF-MEMBER')).toHaveLength(0);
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
      expect(findings.filter((f) => f.rule === 'WX-ID-REF-MEMBER')).toHaveLength(0);
    });
  });
});
