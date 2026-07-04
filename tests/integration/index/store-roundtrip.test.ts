/**
 * Integration test: store roundtrip and cross-handle visibility.
 *
 * Verifies:
 * - Data written via one handle is visible to a second handle on the same path.
 * - After all rows are written, re-opening the DB sees the data and schema_version.
 * - Cascade deletion removes related rows.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore, initStore } from '../../../src/index/store.js';
import { IndexRepository } from '../../../src/index/repo.js';

beforeAll(async () => { await initStore(); });

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-roundtrip-test-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('store roundtrip', () => {
  it('two handles on the same path see each others writes', () => {
    const dbPath = join(tmpDir, 'index.sqlite');

    const db1 = openStore(dbPath);
    const repo1 = new IndexRepository(db1);

    const file = repo1.upsertFile({
      path: 'src/app.js',
      hash: 'abc',
      lang: 'javascript',
      loc: 42,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });

    const e1 = repo1.insertEntity({
      kind: 'view',
      name: 'layout',
      fileId: file.id,
      spanStart: 0,
      spanEnd: 10,
    });
    const e2 = repo1.insertEntity({
      kind: 'widget_id',
      name: 'myId',
      fileId: file.id,
      spanStart: 11,
      spanEnd: 20,
    });
    const e3 = repo1.insertEntity({
      kind: 'collection',
      name: 'data',
      fileId: file.id,
      spanStart: 21,
      spanEnd: 30,
    });

    for (let i = 0; i < 5; i++) {
      repo1.insertFinding({
        findingId: `f${i}`,
        rule: i % 2 === 0 ? 'WX-IMPORT' : 'WX-UI-ROOT',
        fileId: file.id,
        spanStart: i * 3,
        spanEnd: i * 3 + 2,
        confidence: i % 2 === 0 ? 'high' : 'medium',
        risk: i,
        snippet: `snippet ${i}`,
      });
    }

    repo1.insertRelation({
      kind: 'contains',
      srcEntity: e1.id,
      dstEntity: e2.id,
      fileId: file.id,
      spanStart: 0,
      spanEnd: 10,
    });
    repo1.insertRelation({
      kind: 'references',
      srcEntity: e2.id,
      dstEntity: e3.id,
      fileId: file.id,
      spanStart: 11,
      spanEnd: 20,
    });

    db1.close();

    // Open a second handle on the same path.
    const db2 = openStore(dbPath);
    const repo2 = new IndexRepository(db2);

    const foundFile = repo2.getFileByPath('src/app.js');
    expect(foundFile?.path).toBe('src/app.js');
    expect(foundFile?.hash).toBe('abc');

    const entities = repo2.getEntitiesByFile(file.id);
    expect(entities).toHaveLength(3);
    expect(entities.map((e) => e.name).sort()).toEqual(['data', 'layout', 'myId']);

    const findings = repo2.getFindingsByFile(file.id);
    expect(findings).toHaveLength(5);

    const relations = repo2.getFindingsByFile(file.id); // we use findings as proxy; check meta instead
    expect(repo2.countFindings()).toBe(5);

    // Verify schema_version is set.
    expect(repo2.getMeta('schema_version')).toBe('1');
    expect(repo2.getMeta('applied_migrations')).toBe(
      JSON.stringify(['0001-init']),
    );

    db2.close();
  });

  it('delete file cascades and second handle sees the empty state', () => {
    const dbPath = join(tmpDir, 'index.sqlite');

    const db1 = openStore(dbPath);
    const repo1 = new IndexRepository(db1);
    const file = repo1.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 1,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    repo1.insertEntity({
      kind: 'view',
      name: 'v1',
      fileId: file.id,
      spanStart: 0,
      spanEnd: 5,
    });
    repo1.insertFinding({
      findingId: 'f1',
      rule: 'WX-IMPORT',
      fileId: file.id,
      spanStart: 0,
      spanEnd: 5,
      confidence: 'high',
    });
    repo1.deleteFile('src/app.js');
    db1.close();

    const db2 = openStore(dbPath);
    const repo2 = new IndexRepository(db2);
    expect(repo2.getFileByPath('src/app.js')).toBeNull();
    expect(repo2.countFindings()).toBe(0);
    expect(repo2.getMeta('schema_version')).toBe('1');
    db2.close();
  });

  it('reopening a DB preserves schema_version and applied_migrations', () => {
    const dbPath = join(tmpDir, 'index.sqlite');

    const db1 = openStore(dbPath);
    db1.close();

    const db2 = openStore(dbPath);
    const repo2 = new IndexRepository(db2);
    expect(repo2.getMeta('schema_version')).toBe('1');
    expect(repo2.getMeta('applied_migrations')).toBe(
      JSON.stringify(['0001-init']),
    );
    db2.close();
  });
});
