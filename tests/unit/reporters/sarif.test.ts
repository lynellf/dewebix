/**
 * Tests for src/reporters/sarif.ts (Task M3.9)
 * Per m3-plan-ledger-verify.md §5 Task M3.9
 */

import { describe, it, expect } from 'vitest';
import { emitSarif, type Finding } from '../../../src/reporters/sarif.js';

describe('emitSarif', () => {
  it('emits valid SARIF 2.1.0 structure', () => {
    const findings: Finding[] = [];
    const sarif = emitSarif(findings) as { version: string; runs: unknown[] };

    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs).toHaveLength(1);
  });

  it('emits 26 rule definitions in the catalog', () => {
    const sarif = emitSarif([]) as { runs: { tool: { driver: { rules: unknown[] } } }[] };
    const rules = sarif.runs[0].tool.driver.rules;
    expect(rules.length).toBeGreaterThanOrEqual(26);
  });

  it('maps findings to SARIF results', () => {
    const findings: Finding[] = [
      {
        file: 'src/app.js',
        line: 5,
        ruleId: 'WX-IMPORT',
        message: 'Webix import detected',
        severity: 'error',
      },
    ];
    const sarif = emitSarif(findings) as { runs: { results: unknown[] }[] };

    expect(sarif.runs[0].results).toHaveLength(1);
    const result = sarif.runs[0].results[0] as { ruleId: string; level: string };
    expect(result.ruleId).toBe('WX-IMPORT');
    expect(result.level).toBe('error');
  });

  it('uses default level from rule catalog when severity not specified', () => {
    const findings: Finding[] = [
      {
        file: 'src/app.js',
        ruleId: 'WX-LOCALE',
        message: 'Webix i18n detected',
      },
    ];
    const sarif = emitSarif(findings) as { runs: { results: unknown[] }[] };
    const result = sarif.runs[0].results[0] as { ruleId: string; level: string };
    expect(result.ruleId).toBe('WX-LOCALE');
    expect(result.level).toBe('note');
  });

  it('maps severity override correctly', () => {
    const findings: Finding[] = [
      {
        file: 'src/app.js',
        ruleId: 'WX-IMPORT',
        message: 'Webix import',
        severity: 'warning',
      },
    ];
    const sarif = emitSarif(findings) as { runs: { results: unknown[] }[] };
    const result = sarif.runs[0].results[0] as { level: string };
    expect(result.level).toBe('warning');
  });

  it('includes artifactLocation with file path', () => {
    const findings: Finding[] = [
      {
        file: 'components/Button.jsx',
        line: 10,
        ruleId: 'WX-IMPORT',
        message: 'Found webix',
      },
    ];
    const sarif = emitSarif(findings) as { runs: { results: unknown[] }[] };
    const result = sarif.runs[0].results[0] as { locations: unknown[] };
    const locations = result.locations as Array<{ physicalLocation: { artifactLocation: { uri: string } } }>;
    expect(locations[0].physicalLocation.artifactLocation.uri).toBe('components/Button.jsx');
  });

  it('includes line number in region', () => {
    const findings: Finding[] = [
      {
        file: 'app.js',
        line: 42,
        ruleId: 'WX-IMPORT',
        message: 'Found webix',
      },
    ];
    const sarif = emitSarif(findings) as { runs: { results: unknown[] }[] };
    const result = sarif.runs[0].results[0] as { locations: unknown[] };
    const locations = result.locations as Array<{ physicalLocation: { region: { startLine: number } } }>;
    expect(locations[0].physicalLocation.region.startLine).toBe(42);
  });
});
