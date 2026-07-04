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
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-repo-test-'));
  db = openStore(join(tmpDir, 'index.sqlite'));
  repo = new IndexRepository(db);
});

afterEach(() => {
  db.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

// ─── Files ──────────────────────────────────────────────────────────────────

describe('files', () => {
  it('upsertFile returns a FileRecord with all fields', () => {
    const file = repo.upsertFile({
      path: 'src/app.js',
      hash: 'abc123',
      lang: 'javascript',
      loc: 42,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(file.id).toBeGreaterThan(0);
    expect(file.path).toBe('src/app.js');
    expect(file.hash).toBe('abc123');
    expect(file.lang).toBe('javascript');
    expect(file.loc).toBe(42);
    expect(file.scannedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('upsertFile replaces on conflict', () => {
    const first = repo.upsertFile({
      path: 'src/app.js',
      hash: 'v1',
      lang: 'js',
      loc: 10,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    const second = repo.upsertFile({
      path: 'src/app.js',
      hash: 'v2',
      lang: 'js',
      loc: 20,
      scannedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(second.id).toBe(first.id);
    expect(second.hash).toBe('v2');
    expect(second.loc).toBe(20);
  });

  it('getFileByPath returns null when missing', () => {
    expect(repo.getFileByPath('does-not-exist')).toBeNull();
  });

  it('getFileByPath returns the file when present', () => {
    repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 0,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    const file = repo.getFileByPath('src/app.js');
    expect(file?.path).toBe('src/app.js');
  });

  it('deleteFile returns true when file existed', () => {
    repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 0,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(repo.deleteFile('src/app.js')).toBe(true);
    expect(repo.getFileByPath('src/app.js')).toBeNull();
  });

  it('deleteFile returns false when file did not exist', () => {
    expect(repo.deleteFile('no-such-file')).toBe(false);
  });
});

// ─── Entities ─────────────────────────────────────────────────────────────────

describe('entities', () => {
  let fileId: number;

  beforeEach(() => {
    const file = repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 10,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    fileId = file.id;
  });

  it('insertEntity returns a full EntityRecord', () => {
    const entity = repo.insertEntity({
      kind: 'view',
      name: 'myLayout',
      fileId,
      spanStart: 0,
      spanEnd: 20,
      dataJson: '{"type":"layout"}',
    });
    expect(entity.id).toBeGreaterThan(0);
    expect(entity.kind).toBe('view');
    expect(entity.name).toBe('myLayout');
    expect(entity.fileId).toBe(fileId);
    expect(entity.dataJson).toBe('{"type":"layout"}');
  });

  it('insertEntity throws on FK violation (orphan)', () => {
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

  it('getEntityById returns entity when found', () => {
    const inserted = repo.insertEntity({
      kind: 'view',
      name: 'myLayout',
      fileId,
      spanStart: 0,
      spanEnd: 20,
    });
    const found = repo.getEntityById(inserted.id);
    expect(found?.name).toBe('myLayout');
  });

  it('getEntityById returns null when not found', () => {
    expect(repo.getEntityById(99999)).toBeNull();
  });

  it('getEntitiesByFile returns all entities for a file', () => {
    repo.insertEntity({ kind: 'view', name: 'a', fileId, spanStart: 0, spanEnd: 5 });
    repo.insertEntity({ kind: 'view', name: 'b', fileId, spanStart: 6, spanEnd: 10 });
    const entities = repo.getEntitiesByFile(fileId);
    expect(entities).toHaveLength(2);
  });

  it('getEntitiesByKind returns filtered entities', () => {
    repo.insertEntity({ kind: 'view', name: 'v1', fileId, spanStart: 0, spanEnd: 5 });
    repo.insertEntity({ kind: 'widget_id', name: 'id1', fileId, spanStart: 6, spanEnd: 10 });
    const views = repo.getEntitiesByKind('view');
    expect(views).toHaveLength(1);
    expect(views[0].name).toBe('v1');
  });
});

// ─── Relations ────────────────────────────────────────────────────────────────

describe('relations', () => {
  it('insertRelation returns a full RelationRecord', () => {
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
      dataJson: '{"parent":"layout"}',
    });
    expect(rel.id).toBeGreaterThan(0);
    expect(rel.kind).toBe('contains');
    expect(rel.fileId).toBe(file.id);
  });
});

// ─── Findings ─────────────────────────────────────────────────────────────────

describe('findings', () => {
  let fileId: number;

  beforeEach(() => {
    const file = repo.upsertFile({
      path: 'src/app.js',
      hash: 'h',
      lang: 'js',
      loc: 10,
      scannedAt: '2026-01-01T00:00:00.000Z',
    });
    fileId = file.id;
  });

  it('insertFinding returns the record when new', () => {
    const finding = repo.insertFinding({
      findingId: 'find-001',
      rule: 'WX-IMPORT',
      fileId,
      spanStart: 0,
      spanEnd: 20,
      confidence: 'high',
      dataJson: '{}',
      snippet: 'import webix from "webix"',
    });
    expect(finding).not.toBeNull();
    expect(finding!.rule).toBe('WX-IMPORT');
  });

  it('insertFinding is idempotent — returns null on duplicate findingId', () => {
    repo.insertFinding({
      findingId: 'find-001',
      rule: 'WX-IMPORT',
      fileId,
      spanStart: 0,
      spanEnd: 20,
      confidence: 'high',
    });
    const second = repo.insertFinding({
      findingId: 'find-001',
      rule: 'WX-IMPORT',
      fileId,
      spanStart: 0,
      spanEnd: 20,
      confidence: 'high',
    });
    expect(second).toBeNull();
  });

  it('getFindingsByFile returns findings for a file', () => {
    repo.insertFinding({
      findingId: 'f1',
      rule: 'WX-IMPORT',
      fileId,
      spanStart: 0,
      spanEnd: 5,
      confidence: 'high',
    });
    repo.insertFinding({
      findingId: 'f2',
      rule: 'WX-UI-ROOT',
      fileId,
      spanStart: 6,
      spanEnd: 10,
      confidence: 'medium',
    });
    const findings = repo.getFindingsByFile(fileId);
    expect(findings).toHaveLength(2);
  });

  it('getFindingsByRule returns findings filtered by rule', () => {
    repo.insertFinding({
      findingId: 'f1',
      rule: 'WX-IMPORT',
      fileId,
      spanStart: 0,
      spanEnd: 5,
      confidence: 'high',
    });
    repo.insertFinding({
      findingId: 'f2',
      rule: 'WX-UI-ROOT',
      fileId,
      spanStart: 6,
      spanEnd: 10,
      confidence: 'medium',
    });
    const findings = repo.getFindingsByRule('WX-IMPORT');
    expect(findings).toHaveLength(1);
    expect(findings[0].rule).toBe('WX-IMPORT');
  });

  it('countFindings returns correct total count', () => {
    repo.insertFinding({
      findingId: 'f1',
      rule: 'WX-IMPORT',
      fileId,
      spanStart: 0,
      spanEnd: 5,
      confidence: 'high',
    });
    repo.insertFinding({
      findingId: 'f2',
      rule: 'WX-UI-ROOT',
      fileId,
      spanStart: 6,
      spanEnd: 10,
      confidence: 'medium',
    });
    expect(repo.countFindings()).toBe(2);
    expect(repo.countFindings('WX-IMPORT')).toBe(1);
    expect(repo.countFindings('NONEXISTENT')).toBe(0);
  });
});

// ─── Meta ─────────────────────────────────────────────────────────────────────

describe('meta', () => {
  it('setMeta and getMeta work round-trip', () => {
    repo.setMeta('test-key', 'test-value');
    expect(repo.getMeta('test-key')).toBe('test-value');
  });

  it('getMeta returns null for missing key', () => {
    expect(repo.getMeta('nonexistent')).toBeNull();
  });

  it('setMeta replaces existing value', () => {
    repo.setMeta('key', 'v1');
    repo.setMeta('key', 'v2');
    expect(repo.getMeta('key')).toBe('v2');
  });
});
