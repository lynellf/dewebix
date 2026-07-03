import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  scanWithCacheSync,
  type FileDisposition,
} from '../../../src/scanners/cache-aware.js';

function defaultConfig() {
  return {
    roots: ['.'],
    include: ['**/*'],
    exclude: ['**/*.min.js', '**/node_modules/**'],
  };
}

let tmpRepo: string;
let cachePath: string;

beforeEach(() => {
  tmpRepo = mkdtempSync(join(tmpdir(), 'dewebix-cache-aware-'));
  mkdirSync(join(tmpRepo, '.dewebix'), { recursive: true });
  cachePath = join(tmpRepo, '.dewebix', 'hash-cache.json');
});

afterEach(() => {
  rmSync(tmpRepo, { recursive: true, force: true });
});

describe('scanWithCacheSync', () => {
  it('returns dispositions for every walked file', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(result.files.length).toBeGreaterThan(0);
  });

  it('disposition status matches extension', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.css'), '.webix_a {}');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const jsDisp = result.files.find((d) => d.file.relative === 'a.js');
    const cssDisp = result.files.find((d) => d.file.relative === 'b.css');
    expect(jsDisp?.status).toMatch(/^(parsed|parse-failed)$/);
    expect(cssDisp?.status).toBe('css');
  });

  it('cached when hash matches', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    // Pre-populate cache with the correct hash.
    const content = 'const x = 1;';
    const { createHash } = require('node:crypto');
    const hash = createHash('sha256').update(content).digest('hex');
    writeFileSync(
      cachePath,
      JSON.stringify({ v: 1, hashes: { 'a.js': hash } }),
      'utf-8',
    );

    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const disp = result.files.find((d) => d.file.relative === 'a.js');
    expect(disp?.status).toBe('cached');
  });

  it('parsed when hash differs', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    // Pre-populate cache with a wrong hash.
    writeFileSync(
      cachePath,
      JSON.stringify({ v: 1, hashes: { 'a.js': 'deadbeef'.repeat(8) } }),
      'utf-8',
    );

    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const disp = result.files.find((d) => d.file.relative === 'a.js');
    expect(disp?.status).toMatch(/^(parsed|parse-failed)$/);
  });

  it('cache is written at end', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    expect(existsSync(cachePath)).toBe(false);
    scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(existsSync(cachePath)).toBe(true);
    const data = JSON.parse(readFileSync(cachePath, 'utf-8'));
    expect(data.hashes['a.js']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('cache is not written on empty tree', () => {
    // No files written.
    expect(existsSync(cachePath)).toBe(false);
    scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    // Cache file should not exist (no files to cache).
    expect(existsSync(cachePath)).toBe(false);
  });

  it('parseResult.ok === false propagates for broken file', () => {
    writeFileSync(join(tmpRepo, 'broken.js'), 'const = ;');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const disp = result.files.find((d) => d.file.relative === 'broken.js');
    expect(disp?.status).toBe('parse-failed');
    if (disp?.status === 'parse-failed') {
      expect(disp.parseResult?.ok).toBe(false);
    }
  });

  it('cssFindings is populated for CSS files', () => {
    writeFileSync(join(tmpRepo, 'styles.css'), '.webix_hcell {}');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const disp = result.files.find((d) => d.file.relative === 'styles.css');
    expect(disp?.status).toBe('css');
    if (disp?.status === 'css') {
      expect(disp.cssFindings).toBeDefined();
      expect(disp.cssFindings!.length).toBeGreaterThan(0);
    }
  });

  it('unsupported extensions are recorded', () => {
    writeFileSync(join(tmpRepo, 'data.json'), '{"a":1}');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const disp = result.files.find((d) => d.file.relative === 'data.json');
    expect(disp?.status).toBe('unsupported');
  });

  it('summary totals add up', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.css'), '.webix_a {}');
    writeFileSync(join(tmpRepo, 'c.json'), '{}');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    const { summary } = result;
    expect(
      summary.cached +
        summary.parsed +
        summary.parseFailed +
        summary.cssScanned +
        summary.legacyRecorded +
        summary.unsupported,
    ).toBe(summary.totalFiles);
  });

  it('hash is sha256 (64 hex chars)', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    for (const disp of result.files) {
      if (disp.hash) {
        expect(disp.hash).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });
});
