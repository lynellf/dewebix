import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const DEWEBIX_BIN = join(__dirname, '../../../dist/bin/dewebix.js');

describe('CLI boot', () => {
  it('prints version with --version flag', () => {
    const output = execSync(`node ${DEWEBIX_BIN} --version`, {
      encoding: 'utf-8',
    }).trim();
    expect(output).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('exits 0 with --help', () => {
    expect(() => {
      execSync(`node ${DEWEBIX_BIN} --help`, { encoding: 'utf-8' });
    }).not.toThrow();
  });

  it('prints help with --help', () => {
    const output = execSync(`node ${DEWEBIX_BIN} --help`, {
      encoding: 'utf-8',
    });
    expect(output).toContain('Usage:');
    expect(output).toContain('dewebix');
  });
});
