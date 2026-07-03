import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scanWithCacheSync } from '../../../src/scanners/cache-aware.js';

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
  tmpRepo = mkdtempSync(join(tmpdir(), 'dewebix-cache-aware-it-'));
  cachePath = join(tmpRepo, '.dewebix', 'hash-cache.json');
});

afterEach(() => {
  rmSync(tmpRepo, { recursive: true, force: true });
});

describe('cache-aware integration', () => {
  it('second run on unchanged tree skips all files (cached)', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.css'), '.webix_a {}');

    const first = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(first.summary.parsed).toBeGreaterThan(0); // a.js parsed
    expect(first.summary.cssScanned).toBe(1); // b.css scanned

    // Second run: same files, no edits.
    const second = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(second.summary.cached).toBe(2); // both files cached
    expect(second.summary.parsed).toBe(0);
    expect(second.summary.cssScanned).toBe(0);
  });

  it('single-file edit invalidates only that file', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.js'), 'const y = 2;');

    const first = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(first.summary.parsed).toBe(2);

    // Edit b.js only.
    writeFileSync(join(tmpRepo, 'b.js'), 'const y = 999;');

    const second = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(second.summary.cached).toBe(1); // a.js
    expect(second.summary.parsed).toBe(1); // b.js re-parsed
  });

  it('deleted file is pruned from cache', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.js'), 'const y = 2;');

    scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });

    const before = JSON.parse(readFileSync(cachePath, 'utf-8'));
    expect(Object.keys(before.hashes)).toHaveLength(2);

    rmSync(join(tmpRepo, 'b.js'));

    scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });

    const after = JSON.parse(readFileSync(cachePath, 'utf-8'));
    expect(Object.keys(after.hashes)).toEqual(['a.js']);
  });

  it('parser failure does not throw', () => {
    writeFileSync(join(tmpRepo, 'broken.js'), 'const = ;');

    const result = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(result.summary.parseFailed).toBe(1);
    const disp = result.files.find((d) => d.file.relative === 'broken.js');
    expect(disp?.status).toBe('parse-failed');
  });

  it('CSS files are cached on second run', () => {
    writeFileSync(join(tmpRepo, 'styles.css'), '.webix_hcell {}');

    const first = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(first.summary.cssScanned).toBe(1);

    const second = scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(second.summary.cached).toBe(1);
    expect(second.summary.cssScanned).toBe(0);
  });

  it('cache file is created with parent directory on first run', () => {
    expect(existsSync(cachePath)).toBe(false);
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    scanWithCacheSync({
      repoRoot: tmpRepo,
      config: defaultConfig(),
      cachePath,
    });
    expect(existsSync(cachePath)).toBe(true);
  });
});
