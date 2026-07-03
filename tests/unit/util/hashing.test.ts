import { describe, it, expect } from 'vitest';
import {
  findingIdHash,
  buildFindingId,
  type FindingIdInputs,
} from '../../../src/util/hashing.js';

const BASE: FindingIdInputs = {
  rule: 'WX-IMPORT',
  astPath: ['Program', 'body', 0],
  entityId: 'ordersGrid',
};

describe('findingIdHash', () => {
  it('same inputs → same 8-char hex', () => {
    const h1 = findingIdHash(BASE);
    const h2 = findingIdHash(BASE);
    expect(h1).toBe(h2);
  });

  it('different rule → different hash', () => {
    const h1 = findingIdHash(BASE);
    const h2 = findingIdHash({ ...BASE, rule: 'WX-UI-ROOT' });
    expect(h1).not.toBe(h2);
  });

  it('different entityId → different hash', () => {
    const h1 = findingIdHash(BASE);
    const h2 = findingIdHash({ ...BASE, entityId: 'differentGrid' });
    expect(h1).not.toBe(h2);
  });

  it('different astPath → different hash', () => {
    const h1 = findingIdHash(BASE);
    const h2 = findingIdHash({ ...BASE, astPath: ['Program', 'body', 1] });
    expect(h1).not.toBe(h2);
  });

  it('empty inputs are stable (produce 8 chars)', () => {
    const h = findingIdHash({ rule: '', astPath: [], entityId: '' });
    expect(h).toMatch(/^[0-9a-f]{8}$/);
  });

  it('length is exactly 8 characters', () => {
    expect(findingIdHash(BASE)).toHaveLength(8);
  });

  it('hash is hex-only', () => {
    expect(findingIdHash(BASE)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('NUL-separator prevents collision: WX-A+["B"]+C ≠ WX+["A.B"]+C', () => {
    // This is the collision test that proves the NUL separator works.
    const h1 = findingIdHash({ rule: 'WX-A', astPath: ['B'], entityId: 'C' });
    const h2 = findingIdHash({ rule: 'WX', astPath: ['A.B'], entityId: 'C' });
    expect(h1).not.toBe(h2);
  });

  it('astPath with array indices only (no line numbers)', () => {
    // The astPath should only contain structural segments, not line numbers.
    const h1 = findingIdHash({ rule: 'R', astPath: ['Program', 'body', 0], entityId: 'e' });
    const h2 = findingIdHash({ rule: 'R', astPath: ['Program', 'body', 1], entityId: 'e' });
    expect(h1).not.toBe(h2);
    // Different indices → different hash (structural difference, not line-number difference).
  });
});

describe('buildFindingId', () => {
  it('returns full form matching ^<rule>:<path>:<8-hex>$', () => {
    const id = buildFindingId(BASE, 'src/orders/grid.ts');
    expect(id).toMatch(/^WX-IMPORT:src\/orders\/grid\.ts:[0-9a-f]{8}$/);
  });

  it('file path change → different finding ID', () => {
    const id1 = buildFindingId(BASE, 'src/path/a.js');
    const id2 = buildFindingId(BASE, 'src/path/b.js');
    expect(id1).not.toBe(id2);
  });

  it('Windows backslashes are normalized to forward slashes', () => {
    const id1 = buildFindingId(BASE, 'src/path/to/file.js');
    const id2 = buildFindingId(BASE, 'src\\path\\to\\file.js');
    expect(id1).toBe(id2);
  });

  it('id contains the hash portion', () => {
    const hash = findingIdHash(BASE);
    const id = buildFindingId(BASE, 'src/index.ts');
    expect(id).toContain(hash);
  });
});
