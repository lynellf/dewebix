import { describe, it, expect } from 'vitest';
import { BABEL_PARSER_OPTIONS } from '../../../src/scanners/parser-options.js';

describe('BABEL_PARSER_OPTIONS', () => {
  it('plugin list is frozen', () => {
    expect(Object.isFrozen(BABEL_PARSER_OPTIONS)).toBe(true);
  });

  it('plugin list contains required plugins', () => {
    const names = BABEL_PARSER_OPTIONS.plugins.map((p) =>
      typeof p === 'string' ? p : p[0],
    );
    const required = [
      'jsx',
      'typescript',
      'classProperties',
      'decorators',
      'dynamicImport',
      'optionalChaining',
      'nullishCoalescingOperator',
      'objectRestSpread',
      'asyncGenerators',
    ];
    for (const plugin of required) {
      expect(names).toContain(plugin);
    }
  });

  it('errorRecovery is enabled', () => {
    expect(BABEL_PARSER_OPTIONS.errorRecovery).toBe(true);
  });

  it('sourceType is unambiguous', () => {
    expect(BABEL_PARSER_OPTIONS.sourceType).toBe('unambiguous');
  });

  it('parser does not throw on broken source (errorRecovery)', async () => {
    // Dynamic import to avoid top-level side effects.
    const { parseSource } = await import('../../../src/scanners/parser.js');
    const result = parseSource('const = ;', '.js');
    expect(result.ok).toBe(false);
    expect((result as { ok: false; errors: unknown[] }).errors).toHaveLength(
      1,
    );
  });
});
