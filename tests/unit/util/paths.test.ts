import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  toRepoRelative,
  sha256File,
  sha256Buffer,
  normalizeRepoPath,
  isInsideRepo,
} from '../../../src/util/paths.js';

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-paths-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('toRepoRelative', () => {
  it('returns repo-relative POSIX path for a nested file', () => {
    const repoRoot = tmpDir;
    const absPath = join(repoRoot, 'src', 'foo', 'bar.ts');
    mkdirSync(join(repoRoot, 'src', 'foo'), { recursive: true });
    writeFileSync(absPath, '');
    const rel = toRepoRelative(repoRoot, absPath);
    expect(rel).toBe('src/foo/bar.ts');
  });

  it('returns single filename for a root-level file', () => {
    const repoRoot = tmpDir;
    const absPath = join(repoRoot, 'index.ts');
    writeFileSync(absPath, '');
    const rel = toRepoRelative(repoRoot, absPath);
    expect(rel).toBe('index.ts');
  });
});

describe('normalizeRepoPath', () => {
  it('strips backslashes (Windows-style input)', () => {
    expect(normalizeRepoPath('src\\foo\\bar.ts')).toBe('src/foo/bar.ts');
  });

  it('strips leading ./ prefix', () => {
    expect(normalizeRepoPath('./src/foo.ts')).toBe('src/foo.ts');
  });

  it('handles already-normalized paths unchanged', () => {
    expect(normalizeRepoPath('src/foo/bar.ts')).toBe('src/foo/bar.ts');
  });

  it('strips ./ from a bare filename', () => {
    expect(normalizeRepoPath('./index.ts')).toBe('index.ts');
  });
});

describe('isInsideRepo', () => {
  it('returns true for a descendant file', () => {
    const repoRoot = tmpDir;
    const candidate = join(repoRoot, 'a', 'b', 'c.ts');
    mkdirSync(join(repoRoot, 'a', 'b'), { recursive: true });
    writeFileSync(candidate, '');
    expect(isInsideRepo(repoRoot, candidate)).toBe(true);
  });

  it('returns true for the repo root itself', () => {
    expect(isInsideRepo(tmpDir, tmpDir)).toBe(true);
  });

  it('returns false for a sibling path', () => {
    const siblingDir = mkdtempSync(join(tmpdir(), 'dewebix-sibling-'));
    const result = isInsideRepo(tmpDir, join(siblingDir, 'x.ts'));
    rmSync(siblingDir, { recursive: true, force: true });
    expect(result).toBe(false);
  });

  it('returns false for an absolute path outside the repo', () => {
    const repoRoot = tmpDir;
    expect(isInsideRepo(repoRoot, '/etc/passwd')).toBe(false);
  });

  it('returns false for a relative path that escapes the repo', () => {
    const repoRoot = tmpDir;
    expect(isInsideRepo(repoRoot, '../other/file.ts')).toBe(false);
  });

  it('accepts a relative path inside the repo', () => {
    const repoRoot = tmpDir;
    expect(isInsideRepo(repoRoot, 'src/index.ts')).toBe(true);
  });
});

describe('sha256Buffer', () => {
  it('is deterministic: same input → same hex', () => {
    const input = 'Hello, world!';
    const h1 = sha256Buffer(input);
    const h2 = sha256Buffer(input);
    expect(h1).toBe(h2);
  });

  it('differs for different inputs', () => {
    const h1 = sha256Buffer('a');
    const h2 = sha256Buffer('b');
    expect(h1).not.toBe(h2);
  });

  it('returns 64 hex characters', () => {
    const h = sha256Buffer('any input');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('works with Buffer input', () => {
    const buf = Buffer.from('test content');
    const h = sha256Buffer(buf);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('sha256File', () => {
  it('matches sha256Buffer for the same file bytes', async () => {
    const filePath = join(tmpDir, 'test.txt');
    const content = 'File content here';
    writeFileSync(filePath, content, 'utf-8');

    const fileHash = await sha256File(filePath);
    const bufHash = sha256Buffer(content);

    expect(fileHash).toBe(bufHash);
  });

  it('rejects a missing file with ENOENT', async () => {
    const missing = join(tmpDir, 'no-such-file.txt');
    await expect(sha256File(missing)).rejects.toThrow();
    try {
      await sha256File(missing);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code;
      expect(code).toBe('ENOENT');
    }
  });

  it('rejects a directory', async () => {
    const dirPath = join(tmpDir, 'subdir');
    mkdirSync(dirPath);
    await expect(sha256File(dirPath)).rejects.toThrow();
    try {
      await sha256File(dirPath);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code;
      expect(code).toBe('EISDIR');
    }
  });

  it('returns 64 hex chars for a file', async () => {
    const filePath = join(tmpDir, 'data.txt');
    writeFileSync(filePath, 'some content');
    const h = await sha256File(filePath);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});
