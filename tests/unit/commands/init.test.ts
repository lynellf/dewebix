import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInit } from '../../../src/commands/init.js';

const validFullConfig = {
  roots: ['.'],
  include: ['src/**/*.{js,jsx,ts,tsx}', 'styles/**/*.{css,scss,less}'],
  exclude: ['**/node_modules/**', '**/dist/**', '**/*.min.js'],
  webixGlobals: ['webix', '$$'],
  webix: { version: 'auto' },
  aliases: 'auto',
  customProxyPrefixes: [],
  wrapperHints: [],
  knownReactWrapperNames: ['WebixView', 'WebixWidget', 'WebixHost'],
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

describe('init command', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-init-test-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates dewebix.config.json in an empty directory', () => {
    runInit({ force: false, cwd: tmpDir });

    const configPath = join(tmpDir, 'dewebix.config.json');
    expect(existsSync(configPath)).toBe(true);

    const content = readFileSync(configPath, 'utf-8');
    expect(content).toContain('# managed by dewebix init');
    const json = content.replace(/^#.*\n/, '');
    const config = JSON.parse(json);
    expect(config.roots).toEqual(['.']);
    expect(config.webixGlobals).toContain('webix');
  });

  it('is idempotent - does not modify existing valid config', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    const originalConfig = { ...validFullConfig, roots: ['custom-dir'] };
    writeFileSync(configPath, JSON.stringify(originalConfig, null, 2) + '\n', 'utf-8');
    const originalContent = readFileSync(configPath, 'utf-8');

    runInit({ force: false, cwd: tmpDir });

    const afterContent = readFileSync(configPath, 'utf-8');
    expect(afterContent).toEqual(originalContent);
  });

  it('--force rewrites existing config', () => {
    const configPath = join(tmpDir, 'dewebix.config.json');
    writeFileSync(
      configPath,
      JSON.stringify({ ...validFullConfig, roots: ['old'] }, null, 2),
      'utf-8',
    );

    runInit({ force: true, cwd: tmpDir });

    const content = readFileSync(configPath, 'utf-8');
    const json = content.replace(/^#.*\n/, '');
    const config = JSON.parse(json);
    expect(config.roots).toEqual(['.']); // New default
  });

  it('adds wrapper hints from probe', () => {
    const srcDir = join(tmpDir, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'WebixWrapper.tsx'), 'import React from "react";', 'utf-8');
    writeFileSync(
      join(tmpDir, 'package.json'),
      JSON.stringify({ dependencies: { webix: '*' } }),
      'utf-8',
    );

    runInit({ force: false, cwd: tmpDir });

    const configPath = join(tmpDir, 'dewebix.config.json');
    const content = readFileSync(configPath, 'utf-8');
    const json = content.replace(/^#.*\n/, '');
    const config = JSON.parse(json);
    expect(config.wrapperHints.length).toBeGreaterThan(0);
  });
});
