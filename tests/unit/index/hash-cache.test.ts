import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readHashCache, writeHashCache } from '../../../src/index/hash-cache.js';
import { HashCacheError } from '../../../src/index/errors.js';

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-hashcache-test-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('readHashCache()', () => {
  it('returns an empty Map when file does not exist', () => {
    const cache = readHashCache(join(tmpDir, 'no-such-file.json'));
    expect(cache.size).toBe(0);
  });

  it('parses a valid cache file', () => {
    const path = join(tmpDir, 'cache.json');
    writeFileSync(
      path,
      JSON.stringify({ v: 1, hashes: { 'src/a.js': 'abc', 'src/b.js': 'def' } }),
      'utf-8',
    );
    const cache = readHashCache(path);
    expect(cache.get('src/a.js')).toBe('abc');
    expect(cache.get('src/b.js')).toBe('def');
  });

  it('returns an empty Map on corrupt JSON', () => {
    const path = join(tmpDir, 'cache.json');
    writeFileSync(path, 'not valid json {', 'utf-8');
    const cache = readHashCache(path);
    expect(cache.size).toBe(0);
  });

  it('returns an empty Map when hashes field is not an object', () => {
    const path = join(tmpDir, 'cache.json');
    writeFileSync(path, JSON.stringify({ v: 1, hashes: 'not-an-object' }), 'utf-8');
    const cache = readHashCache(path);
    expect(cache.size).toBe(0);
  });

  it('returns an empty Map when a hash value is not a string', () => {
    const path = join(tmpDir, 'cache.json');
    writeFileSync(
      path,
      JSON.stringify({ v: 1, hashes: { 'src/a.js': 123 } }),
      'utf-8',
    );
    const cache = readHashCache(path);
    expect(cache.size).toBe(0);
  });

  it('reads unknown top-level keys without error', () => {
    const path = join(tmpDir, 'cache.json');
    writeFileSync(
      path,
      JSON.stringify({
        v: 1,
        hashes: { 'src/a.js': 'abc' },
        customField: { nested: true },
      }),
      'utf-8',
    );
    const cache = readHashCache(path);
    expect(cache.get('src/a.js')).toBe('abc');
  });
});

describe('writeHashCache()', () => {
  it('writes a valid cache file', () => {
    const path = join(tmpDir, 'cache.json');
    const cache = new Map<string, string>([
      ['src/a.js', 'abc'],
      ['src/b.js', 'def'],
    ]);
    writeHashCache(cache, path);
    const raw = readFileSync(path, 'utf-8');
    const data = JSON.parse(raw);
    expect(data.v).toBe(2);
    expect(data.hashes['src/a.js']).toBe('abc');
    expect(data.hashes['src/b.js']).toBe('def');
  });

  it('creates parent directories when they do not exist', () => {
    const path = join(tmpDir, 'nested', 'deep', 'cache.json');
    writeHashCache(new Map(), path);
    expect(existsSync(path)).toBe(true);
  });

  it('preserves unknown top-level keys across a write cycle', () => {
    const path = join(tmpDir, 'cache.json');
    // Write initial file with extra key.
    writeFileSync(
      path,
      JSON.stringify({ v: 1, hashes: {}, customMeta: { repo: 'test' } }),
      'utf-8',
    );

    // Write new cache (should preserve customMeta).
    writeHashCache(new Map([['src/a.js', 'abc']]), path);
    const raw = readFileSync(path, 'utf-8');
    const data = JSON.parse(raw);
    expect(data.customMeta).toEqual({ repo: 'test' });
    expect(data.hashes['src/a.js']).toBe('abc');
  });

  it('throws HashCacheError when directory creation fails (path is a file)', () => {
    const filePath = join(tmpDir, 'afile');
    writeFileSync(filePath, 'content', 'utf-8');
    expect(() => writeHashCache(new Map(), join(filePath, 'sub', 'cache.json'))).toThrow(
      HashCacheError,
    );
  });
});

describe('read/write round-trip', () => {
  it('round-trip preserves all entries', () => {
    const path = join(tmpDir, 'cache.json');
    const original = new Map<string, string>([
      ['src/a.js', 'aaa'],
      ['src/b.js', 'bbb'],
      ['styles/main.css', 'ccc'],
    ]);
    writeHashCache(original, path);
    const readBack = readHashCache(path);
    expect(readBack.size).toBe(3);
    expect(readBack.get('src/a.js')).toBe('aaa');
    expect(readBack.get('src/b.js')).toBe('bbb');
    expect(readBack.get('styles/main.css')).toBe('ccc');
  });
});
