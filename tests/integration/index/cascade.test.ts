/**
 * Integration test: cascade deletion and FK enforcement.
 *
 * Verifies:
 * - Deleting a file row removes its entities/findings/relations via cascade.
 * - Attempting to insert an orphan entity (FK violation) is rejected.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore, initStore } from '../../../src/index/store.js';
import { IndexRepository } from '../../../src/index/repo.js';
import { StoreError } from '../../../src/index/errors.js';

beforeAll(async () => { await initStore(); });

let tmpDir: string;
let db: ReturnType<typeof openStore>;
let repo: IndexRepository;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-cascade-test-'));
  db = openStore(join(tmpDir, 'index.sqlite'));
  repo = new IndexRepository(db);
});

afterEach(() => {
  db.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('FK cascade on file delete', () => {
  it('deleting a file cascades to entities', () => {
    const file = repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 10,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    repo.insertEntity({
      kind: 'view',
      name: 'myView',
      fileId: file.id,
      spanStart: 0,
      spanEnd: 20,
    });
    repo.insertEntity({
      kind: 'widget_id',
      name: 'myId',
      fileId: file.id,
      spanStart: 21,
      spanEnd: 30,
    });

    expect(repo.getEntitiesByFile(file.id)).toHaveLength(2);

    repo.deleteFile('src/app.js');

    expect(repo.getEntitiesByFile(file.id)).toHaveLength(0);
  });

  it('deleting a file cascades to findings', () => {
    const file = repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 10,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    repo.insertFinding({
      findingId: 'f1',
      rule: 'WX-IMPORT',
      fileId: file.id,
      spanStart: 0,
      spanEnd: 10,
      confidence: 'high',
    });
    repo.insertFinding({
      findingId: 'f2',
      rule: 'WX-UI-ROOT',
      fileId: file.id,
      spanStart: 11,
      spanEnd: 20,
      confidence: 'medium',
    });

    expect(repo.getFindingsByFile(file.id)).toHaveLength(2);

    repo.deleteFile('src/app.js');

    expect(repo.getFindingsByFile(file.id)).toHaveLength(0);
  });

  it('deleting a file cascades to relations', () => {
    const file = repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 10,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    const rel = repo.insertRelation({
      kind: 'contains',
      fileId: file.id,
      spanStart: 0,
      spanEnd: 10,
    });

    // Verify relation exists before delete.
    expect(rel.id).toBeGreaterThan(0);

    repo.deleteFile('src/app.js');

    // The relation should be gone (FK cascade).
    const remaining = db
      .prepare<[number], { id: number }>('SELECT id FROM relations WHERE id = ?')
      .get(rel.id);
    expect(remaining).toBeUndefined();
  });
});

describe('FK enforcement — orphan entity insert', () => {
  it('rejects inserting an entity with a non-existent file_id', () => {
    expect(() =>
      repo.insertEntity({
        kind: 'view',
        name: 'orphan',
        fileId: 99999,
        spanStart: 0,
        spanEnd: 10,
      }),
    ).toThrow(StoreError);
  });
});
