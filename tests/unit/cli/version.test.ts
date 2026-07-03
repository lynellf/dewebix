import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const DEWEBIX_BIN = join(__dirname, '../../../dist/bin/dewebix.js');

describe('CLI --version', () => {
  it('prints the version from package.json', () => {
    const output = execSync(`node ${DEWEBIX_BIN} --version`, {
      encoding: 'utf-8',
    }).trim();
    // Should be a valid semver-like version
    expect(output).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('exits with code 0', () => {
    expect(() => {
      execSync(`node ${DEWEBIX_BIN} --version`, { encoding: 'utf-8' });
    }).not.toThrow();
  });
});
