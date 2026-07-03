import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseSource, parseFile, type ParseSuccess } from '../../../src/scanners/parser.js';

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-parser-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('parseSource', () => {
  it('parses valid .js', () => {
    const result = parseSource('const x = 1;', '.js');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.ast.type).toBe('File');
      expect(result.loc.start).toBeGreaterThanOrEqual(0);
      expect(result.loc.end).toBeLessThanOrEqual('const x = 1;'.length);
    }
  });

  it('parses valid .jsx', () => {
    const result = parseSource('const C = () => <div />;', '.jsx');
    expect(result.ok).toBe(true);
  });

  it('parses valid .ts', () => {
    const result = parseSource('const a: number = 1;', '.ts');
    expect(result.ok).toBe(true);
  });

  it('parses valid .tsx', () => {
    const result = parseSource(
      'const C = (p: { x: number }) => <div>{p.x}</div>;',
      '.tsx',
    );
    expect(result.ok).toBe(true);
  });

  it('fails gracefully on broken source', () => {
    const result = parseSource('const = ;', '.js');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('does not throw on bad input (resolves, returns ok:false)', () => {
    expect(() => parseSource('const = ;', '.js')).not.toThrow();
  });

  it('plugin-driven: optional chaining in .ts', () => {
    const result = parseSource('const x = a?.b?.c;', '.ts');
    expect(result.ok).toBe(true);
  });

  it('plugin-driven: nullish coalescing', () => {
    const result = parseSource('const x = a ?? b;', '.js');
    expect(result.ok).toBe(true);
  });

  it('loc.start >= 0 and loc.end <= source.length', () => {
    const source = 'const x = 1;';
    const result = parseSource(source, '.js');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.loc.start).toBeGreaterThanOrEqual(0);
      expect(result.loc.end).toBeLessThanOrEqual(source.length);
    }
  });

  it('strips jsx plugin for .js files', () => {
    // Valid JS that would be invalid JSX: <div> without a preceding expression.
    const source = 'const x = <div />;'; // Not valid in plain JS (JSX not enabled).
    const result = parseSource(source, '.js');
    // Without the jsx plugin, this should fail.
    expect(result.ok).toBe(false);
  });

  it('strips typescript plugin for .js files', () => {
    // Valid TS that is invalid JS: type annotation on a variable.
    const source = 'const x: number = 1;';
    const result = parseSource(source, '.js');
    // Without typescript plugin, this should fail.
    expect(result.ok).toBe(false);
  });
});

describe('parseFile', () => {
  it('reads and parses a valid .js file', async () => {
    const filePath = join(tmpDir, 'valid.js');
    writeFileSync(filePath, 'const x = 42;\n', 'utf-8');
    const result = await parseFile(filePath);
    expect(result.ok).toBe(true);
  });

  it('parses a .ts file with type annotations', async () => {
    const filePath = join(tmpDir, 'valid.ts');
    writeFileSync(filePath, 'const a: number = 1;\n', 'utf-8');
    const result = await parseFile(filePath);
    expect(result.ok).toBe(true);
  });

  it('ENOENT on missing file', async () => {
    const missing = join(tmpDir, 'does-not-exist.js');
    await expect(parseFile(missing)).rejects.toThrow();
  });

  it('broken fixture returns ok:false', async () => {
    const filePath = join(tmpDir, 'broken.js');
    writeFileSync(filePath, 'const = ;', 'utf-8');
    const result = await parseFile(filePath);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });
});
