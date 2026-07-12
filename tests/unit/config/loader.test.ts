import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadConfig, findConfigFile } from '../../../src/config/loader.js';
import { ConfigError } from '../../../src/config/errors.js';
import { defaultConfig } from '../../../src/config/defaults.js';

const validMinimalConfig = {
  roots: ['src'],
  include: ['src/**/*.ts'],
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

describe('config loader', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-test-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns defaults when no config file exists', () => {
    const config = loadConfig({ cwd: tmpDir });
    expect(config).toEqual(defaultConfig);
  });

  it('loads config from cwd when dewebix.config.json exists', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(configPath, JSON.stringify(validMinimalConfig, null, 2), 'utf-8');

    const config = loadConfig({ cwd: tmpDir });
    expect(config.roots).toEqual(['src']);
  });

  it('loads the managed comment header written by dewebix init', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(
      configPath,
      '# managed by dewebix init — see docs/initial-spec.md §15\n' + JSON.stringify(validMinimalConfig),
      'utf-8',
    );

    expect(loadConfig({ cwd: tmpDir }).roots).toEqual(['src']);
  });

  it('prefers --config flag over cwd', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(configPath, JSON.stringify(validMinimalConfig, null, 2), 'utf-8');

    const otherDir = mkdtempSync(join(tmpdir(), 'dewebix-other-'));
    try {
      const config = loadConfig({ cwd: otherDir, configPath });
      expect(config.roots).toEqual(['src']);
    } finally {
      rmSync(otherDir, { recursive: true, force: true });
    }
  });

  it('prefers --config over DEWEBIX_CONFIG env', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(configPath, JSON.stringify(validMinimalConfig, null, 2), 'utf-8');

    const otherDir = mkdtempSync(join(tmpdir(), 'dewebix-other-'));
    try {
      const oldEnv = process.env.DEWEBIX_CONFIG;
      process.env.DEWEBIX_CONFIG = join(otherDir, 'wrong.json');
      try {
        const config = loadConfig({ cwd: otherDir, configPath });
        expect(config.roots).toEqual(['src']);
      } finally {
        if (oldEnv) {
          process.env.DEWEBIX_CONFIG = oldEnv;
        } else {
          delete process.env.DEWEBIX_CONFIG;
        }
      }
    } finally {
      rmSync(otherDir, { recursive: true, force: true });
    }
  });

  it('throws ConfigError for missing --config file', () => {
    expect(() => loadConfig({ configPath: '/nonexistent/config.json' })).toThrow(ConfigError);
  });

  it('throws ConfigError for invalid JSON', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(configPath, '{ invalid json }', 'utf-8');

    expect(() => loadConfig({ cwd: tmpDir })).toThrow(ConfigError);
  });

  it('throws ConfigError for unknown keys', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    const badConfig = { ...validMinimalConfig, unknownKey: true };
    writeFileSync(configPath, JSON.stringify(badConfig, null, 2), 'utf-8');

    expect(() => loadConfig({ cwd: tmpDir })).toThrow(ConfigError);
  });

  it('finds config file by walking up from cwd', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(
      configPath,
      JSON.stringify({ ...validMinimalConfig, roots: ['from-subdir'] }, null, 2),
      'utf-8',
    );

    const subDir = join(tmpDir, 'src', 'components');
    mkdirSync(subDir, { recursive: true });

    const config = loadConfig({ cwd: subDir });
    expect(config.roots).toEqual(['from-subdir']);
  });

  it('configPath returns the resolved path', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(configPath, JSON.stringify(validMinimalConfig, null, 2), 'utf-8');

    const found = findConfigFile(tmpDir);
    expect(found).toBe(configPath);
  });

  it('configPath returns undefined when no config exists', () => {
    const found = findConfigFile(tmpDir);
    expect(found).toBeUndefined();
  });
});
