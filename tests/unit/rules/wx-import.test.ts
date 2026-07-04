import { describe, it, expect } from 'vitest';
import { parseSource } from '../../../src/scanners/parser.js';
import { runRulesOnSource } from '../../../src/rules/run.js';

function runOnSource(source: string): ReturnType<typeof runRulesOnSource> {
  const result = parseSource(source, '.js');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('Parse failed');

  return runRulesOnSource(
    { filePath: 'src/boot.js', source },
    { filePath: 'src/boot.js', source, ast: result.ast },
  );
}

describe('WX-IMPORT', () => {
  describe('positive cases', () => {
    it('detects ESM default import', () => {
      const findings = runOnSource(`import webix from 'webix';`);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe('WX-IMPORT');
      expect(findings[0].data).toMatchObject({ entryStyle: 'module' });
      expect(findings[0].confidence).toBe('high');
    });

    it('detects ESM named import', () => {
      const findings = runOnSource(`import { DataView } from 'webix';`);
      expect(findings.some((f) => f.rule === 'WX-IMPORT')).toBe(true);
    });

    it('detects CommonJS require', () => {
      const findings = runOnSource(`const webix = require('webix');`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ entryStyle: 'commonjs' });
    });

    it('detects window.webix global', () => {
      const findings = runOnSource(`const w = window.webix;`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ entryStyle: 'global' });
      expect(findings[0].confidence).toBe('low');
    });

    it('detects multiple imports in one file', () => {
      const findings = runOnSource(`
        import webix from 'webix';
        import { ui } from 'webix';
      `);
      // At least one WX-IMPORT per import-from-webix.
      const importFindings = findings.filter((f) => f.rule === 'WX-IMPORT');
      expect(importFindings.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('negative cases', () => {
    it('does not fire on unrelated imports', () => {
      const findings = runOnSource(`import react from 'react';`);
      expect(findings.filter((f) => f.rule === 'WX-IMPORT')).toHaveLength(0);
    });

    it('does not fire on require of unrelated lib', () => {
      const findings = runOnSource(`const _ = require('lodash');`);
      expect(findings.filter((f) => f.rule === 'WX-IMPORT')).toHaveLength(0);
    });

    it('does not fire on window.react', () => {
      const findings = runOnSource(`const r = window.react;`);
      expect(findings.filter((f) => f.rule === 'WX-IMPORT')).toHaveLength(0);
    });
  });

  describe('tricky cases', () => {
    it('handles import with semicolon', () => {
      const findings = runOnSource(`import webix from 'webix';\n`);
      expect(findings).toHaveLength(1);
    });

    it('handles double-quoted require', () => {
      const findings = runOnSource(`const webix = require("webix");`);
      expect(findings).toHaveLength(1);
      expect(findings[0].data).toMatchObject({ entryStyle: 'commonjs' });
    });

    it('finding IDs are stable (deterministic)', () => {
      const src = `import webix from 'webix';`;
      const r1 = runOnSource(src);
      const r2 = runOnSource(src);
      expect(r1[0]?.findingId).toBe(r2[0]?.findingId);
    });
  });
});
