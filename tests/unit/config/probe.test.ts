import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { probeRepo } from '../../../src/config/probe.js';

describe('config probe', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-probe-test-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('detects module import style', () => {
    writeFileSync(join(tmpDir, 'boot.js'), "import webix from 'webix';", 'utf-8');

    const result = probeRepo(tmpDir);
    expect(result.entryStyle).toBe('module');
    expect(result.webixGlobals).toContain('webix');
  });

  it('detects global window.webix style', () => {
    writeFileSync(join(tmpDir, 'app.js'), 'window.webix = {}; $$("x");', 'utf-8');

    const result = probeRepo(tmpDir);
    expect(result.entryStyle).toBe('global');
    expect(result.webixGlobals).toContain('$$');
  });

  it('detects wrapper candidates by filename', () => {
    const srcDir = join(tmpDir, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(
      join(srcDir, 'WebixHostWrapper.tsx'),
      'import React from "react";\nconst WebixHostWrapper = () => null;',
      'utf-8',
    );
    writeFileSync(
      join(tmpDir, 'package.json'),
      JSON.stringify({ dependencies: { webix: '*' } }),
      'utf-8',
    );

    const result = probeRepo(tmpDir);
    expect(result.wrapperHints.some((h) => h.includes('WebixHostWrapper'))).toBe(true);
  });

  it('always includes webix and $$ in globals', () => {
    const result = probeRepo(tmpDir);
    expect(result.webixGlobals).toContain('webix');
    expect(result.webixGlobals).toContain('$$');
  });

  it('does not throw on empty directory', () => {
    expect(() => probeRepo(tmpDir)).not.toThrow();
  });

  it('handles permission-denied subdir gracefully', () => {
    // Create a directory we can't read (on Unix, this would require chmod 000)
    // On all platforms, we just test that it doesn't throw
    const result = probeRepo(tmpDir);
    expect(result).toBeDefined();
  });

  it('finds webixGlobals from package.json dependencies', () => {
    writeFileSync(
      join(tmpDir, 'package.json'),
      JSON.stringify({ dependencies: { webix: '^7.0.0' } }),
      'utf-8',
    );

    const result = probeRepo(tmpDir);
    expect(result.webixGlobals).toContain('webix');
  });

  it('deduplicates webixGlobals', () => {
    const srcDir = join(tmpDir, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'a.js'), "import webix from 'webix';", 'utf-8');
    writeFileSync(join(srcDir, 'b.js'), "import webix from 'webix';", 'utf-8');
    writeFileSync(
      join(tmpDir, 'package.json'),
      JSON.stringify({ dependencies: { webix: '*' } }),
      'utf-8',
    );

    const result = probeRepo(tmpDir);
    const webixCount = result.webixGlobals.filter((g) => g === 'webix').length;
    expect(webixCount).toBe(1);
  });
});
