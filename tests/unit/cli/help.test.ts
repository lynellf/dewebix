import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const DEWEBIX_BIN = join(__dirname, '../../../dist/bin/dewebix.js');

describe('CLI --help', () => {
  it('exits with code 0', () => {
    expect(() => {
      execSync(`node ${DEWEBIX_BIN} --help`, { encoding: 'utf-8' });
    }).not.toThrow();
  });

  it('prints the global flags', () => {
    const output = execSync(`node ${DEWEBIX_BIN} --help`, {
      encoding: 'utf-8',
    });
    // Check that key global flags are present
    expect(output).toContain('--format');
    expect(output).toContain('--config');
    expect(output).toContain('-C');
    expect(output).toContain('--quiet');
    expect(output).toContain('--no-auto-index');
  });

  it('lists available commands', () => {
    const output = execSync(`node ${DEWEBIX_BIN} --help`, {
      encoding: 'utf-8',
    });
    expect(output).toContain('init');
    expect(output).toContain('sweep');
    expect(output).toContain('inventory');
    expect(output).toContain('doctor');
    expect(output).toContain('cache');
  });
});

describe('CLI unknown command', () => {
  it('exits with code 2 for unknown command', () => {
    expect(() => {
      execSync(`node ${DEWEBIX_BIN} nope`, { encoding: 'utf-8' });
    }).toThrow();
    try {
      execSync(`node ${DEWEBIX_BIN} nope`, { encoding: 'utf-8' });
    } catch (e: unknown) {
      const error = e as { status: number };
      expect(error.status).toBe(2);
    }
  });

  it('prints unknown command message to stderr', () => {
    try {
      execSync(`node ${DEWEBIX_BIN} nope`, { encoding: 'utf-8' });
    } catch {
      // Expected
    }
    const output = execSync(`node ${DEWEBIX_BIN} nope 2>&1 || true`, {
      encoding: 'utf-8',
    });
    expect(output).toContain("unknown command 'nope'");
  });
});
