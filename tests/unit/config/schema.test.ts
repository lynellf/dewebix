import { describe, it, expect } from 'vitest';
import { validate } from '../../../src/config/schema.js';
import { defaultConfig } from '../../../src/config/defaults.js';

describe('config schema', () => {
  describe('validate', () => {
    it('accepts a valid default config', () => {
      const result = validate(defaultConfig);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.config.roots).toEqual(['.']);
      }
    });

    it('accepts a minimal valid config', () => {
      const minimal = {
        roots: ['.'],
        include: ['src/**/*.{js,jsx,ts,tsx}'],
        exclude: ['**/node_modules/**'],
        webixGlobals: ['webix', '$$'],
        webix: { version: 'auto' },
        aliases: 'auto',
        customProxyPrefixes: [],
        wrapperHints: [],
        knownReactWrapperNames: ['WebixHost'],
        react: { version: 18, style: 'function-components' },
        targets: {
          table: 'vanilla',
          data: 'fetch',
          state: 'module',
          forms: 'vanilla',
          styles: 'css-modules',
        },
        verify: { allowTodos: true },
        ledger: '.dewebix/state.json',
      };
      const result = validate(minimal);
      expect(result.ok).toBe(true);
    });

    it('rejects unknown keys', () => {
      const bad = { ...defaultConfig, unknownKey: true };
      const result = validate(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes('unknownKey'))).toBe(true);
      }
    });

    it('rejects missing required fields', () => {
      const result = validate({});
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.length).toBeGreaterThan(0);
      }
    });

    it('rejects wrong type for webix.version', () => {
      const bad = {
        ...defaultConfig,
        webix: { version: 123 },
      };
      const result = validate(bad);
      expect(result.ok).toBe(false);
    });

    it('rejects non-array roots', () => {
      const bad = { ...defaultConfig, roots: 'src' };
      const result = validate(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes('roots'))).toBe(true);
      }
    });

    it('rejects invalid targets.table value', () => {
      const bad = {
        ...defaultConfig,
        targets: { ...defaultConfig.targets, table: 'invalid' },
      };
      const result = validate(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes('table'))).toBe(true);
      }
    });
  });
});
