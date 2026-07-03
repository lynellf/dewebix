import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  readdirSync,
  existsSync,
} from 'node:fs';
import * as nodePath from 'node:path';
import { tmpdir } from 'node:os';
import { walk, walkSync, type WalkResult } from '../../../src/scanners/walk.js';

function defaultConfig() {
  return {
    roots: ['.'],
    include: ['**/*'],
    exclude: ['**/*.min.js', '**/node_modules/**'],
  };
}

let tmpRepo: string;

function repoPath(...segments: string[]): string {
  return nodePath.join(tmpRepo, ...segments);
}

function touch(...segments: string[]): void {
  mkdirSync(repoPath(...segments.slice(0, -1)), { recursive: true });
  writeFileSync(repoPath(...segments), '', 'utf-8');
}

beforeEach(() => {
  tmpRepo = mkdtempSync(nodePath.join(tmpdir(), 'dewebix-walk-'));
});

afterEach(() => {
  rmSync(tmpRepo, { recursive: true, force: true });
});

describe('walkSync', () => {
  it('returns empty list for empty tree', () => {
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    expect(result.files).toHaveLength(0);
  });

  it('walks all files in a flat tree', () => {
    touch('a.js');
    touch('b.ts');
    touch('c.jsx');
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    expect(result.files).toHaveLength(3);
  });

  it('walks nested files', () => {
    touch('src', 'foo', 'bar.ts');
    touch('src', 'foo', 'baz.js');
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    expect(result.files.map((f) => f.relative)).toContain('src/foo/bar.ts');
    expect(result.files.map((f) => f.relative)).toContain('src/foo/baz.js');
  });

  it('honors include glob', () => {
    touch('a.js');
    touch('b.ts');
    const config = { ...defaultConfig(), include: ['**/*.ts'] };
    const result = walkSync({ repoRoot: tmpRepo, config });
    expect(result.files.map((f) => f.relative)).toContain('b.ts');
    expect(result.files.map((f) => f.relative)).not.toContain('a.js');
  });

  it('honors exclude glob', () => {
    touch('a.js');
    touch('b.test.js');
    const config = { ...defaultConfig(), exclude: ['**/*.test.*'] };
    const result = walkSync({ repoRoot: tmpRepo, config });
    expect(result.files.map((f) => f.relative)).toContain('a.js');
    expect(result.files.map((f) => f.relative)).not.toContain('b.test.js');
  });

  it('always excludes .git/', () => {
    mkdirSync(repoPath('.git'));
    writeFileSync(repoPath('.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf-8');
    const config = { ...defaultConfig(), include: ['**/*'] };
    const result = walkSync({ repoRoot: tmpRepo, config });
    const gitFiles = result.files.filter((f) => f.relative.startsWith('.git/'));
    expect(gitFiles).toHaveLength(0);
  });

  it('always excludes node_modules/', () => {
    touch('node_modules', 'x.js');
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    expect(result.files.map((f) => f.relative)).not.toContain(
      'node_modules/x.js',
    );
  });

  it('symlink loop terminates within 1 second', () => {
    // Create dir/a as a symlink to dir.
    mkdirSync(repoPath('dir'));
    symlinkSync(repoPath('dir'), repoPath('dir', 'a'));
    touch('dir', 'file.js');

    const start = Date.now();
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(1000);
    expect(result.stats.symlinkLoopDetected).toBeGreaterThanOrEqual(1);
    // The actual file should still be found via the real path.
    const realFile = result.files.find((f) => f.relative === 'dir/file.js');
    expect(realFile).toBeDefined();
  });

  it('deterministic order: two walks produce identical file list', () => {
    touch('a.js');
    touch('b.ts');
    touch('c.jsx');

    const r1 = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    const r2 = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });

    const paths1 = r1.files.map((f) => f.relative);
    const paths2 = r2.files.map((f) => f.relative);
    expect(paths1).toEqual(paths2);
  });

  it('returns absolute + relative pairs', () => {
    touch('src', 'index.ts');
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    expect(result.files.length).toBeGreaterThan(0);
    for (const file of result.files) {
      expect(file.absolute).toBeDefined();
      expect(file.relative).toBeDefined();
      expect(nodePath.isAbsolute(file.absolute)).toBe(true);
    }
  });

  it('reports missing root', () => {
    const config = { ...defaultConfig(), roots: ['does-not-exist'] };
    const result = walkSync({ repoRoot: tmpRepo, config });
    expect(result.skipped).toContainEqual(
      expect.objectContaining({ reason: 'root-missing' }),
    );
  });

  it('excludes a directory via .gitignore', () => {
    mkdirSync(repoPath('build'));
    touch('build', 'out.js');
    touch('src', 'index.js');
    writeFileSync(repoPath('.gitignore'), 'build/\n', 'utf-8');
    const result = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    expect(result.files.map((f) => f.relative)).not.toContain('build/out.js');
    expect(result.files.map((f) => f.relative)).toContain('src/index.js');
  });
});

describe('walk (async stub)', () => {
  it('returns the same result as walkSync', async () => {
    touch('a.js');
    touch('b.ts');
    const syncResult = walkSync({ repoRoot: tmpRepo, config: defaultConfig() });
    const asyncResult = await walk({ repoRoot: tmpRepo, config: defaultConfig() });
    const syncPaths = syncResult.files.map((f) => f.relative).sort();
    const asyncPaths = asyncResult.files.map((f) => f.relative).sort();
    expect(asyncPaths).toEqual(syncPaths);
  });
});
