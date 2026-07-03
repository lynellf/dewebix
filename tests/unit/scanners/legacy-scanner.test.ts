import { describe, it, expect } from 'vitest';
import {
  recordLegacyFile,
  looksBinary,
  type LegacyRecord,
} from '../../../src/scanners/legacy-scanner.js';

describe('recordLegacyFile', () => {
  it('returns a record with all fields', () => {
    const record = recordLegacyFile('src/old.js', 'parse-error', 'Unexpected token');
    expect(record).toEqual({
      relative: 'src/old.js',
      reason: 'parse-error',
      detail: 'Unexpected token',
    });
  });

  it('detail is optional', () => {
    const record = recordLegacyFile('src/old.js', 'binary-detected');
    expect(record.detail).toBeUndefined();
    expect(record.relative).toBe('src/old.js');
    expect(record.reason).toBe('binary-detected');
  });

  it('all reason variants are accepted', () => {
    const reasons = ['parse-error', 'binary-detected', 'too-large'] as const;
    for (const reason of reasons) {
      const record = recordLegacyFile('f.js', reason);
      expect(record.reason).toBe(reason);
    }
  });
});

describe('looksBinary', () => {
  it('true for NUL byte buffer', () => {
    expect(looksBinary(Buffer.from([0, 1, 2]))).toBe(true);
  });

  it('false for plain text', () => {
    expect(looksBinary(Buffer.from('hello world'))).toBe(false);
  });

  it('false for plain text even with non-ASCII', () => {
    expect(looksBinary(Buffer.from('こんにちは世界'))).toBe(false);
  });

  it('only inspects first 8KB', () => {
    // 10 KB of text with binary after.
    const text = 'a'.repeat(8192);
    const binary = '\0binary';
    const buf = Buffer.from(text + binary, 'utf-8');
    expect(looksBinary(buf)).toBe(false);
  });

  it('NUL-byte heuristic does not falsely detect PNG/JPEG as text', () => {
    // PNG magic bytes contain no NUL bytes, so the NUL heuristic returns false.
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(looksBinary(png)).toBe(false);
    // JPEG SOI marker similarly has no NUL bytes.
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    expect(looksBinary(jpeg)).toBe(false);
  });
});
