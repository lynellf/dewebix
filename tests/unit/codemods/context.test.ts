/**
 * Tests for src/codemods/context.ts (Phase 4 Task)
 * Per m4-unblock/phase-4-codemod-context.md
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore, initStore } from '../../../src/index/store.js';
import { CodemodContext } from '../../../src/codemods/context.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';

beforeAll(async () => { await initStore(); });

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-ctx-test-'));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

function openTestDb(): Database {
  return openStore(join(tmpDir, 'index.db'));
}

describe('CodemodContext', () => {
  it('repoPath returns the configured root', () => {
    const db = openTestDb();
    const ctx = new CodemodContext(db, '/my/repo');
    expect(ctx.repoPath()).toBe('/my/repo');
    db.close();
  });

  describe('getFileId / getFilePath', () => {
    it('returns null for unknown file', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);
      expect(ctx.getFileId('no/such/file.js')).toBeNull();
      expect(ctx.getFilePath(999)).toBeNull();
      db.close();
    });

    it('returns file id and path after upserting', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/boot.js', 'abc123', 'js', 10, new Date().toISOString());

      expect(ctx.getFileId('src/boot.js')).toBe(1);
      expect(ctx.getFilePath(1)).toBe('src/boot.js');
      db.close();
    });
  });

  describe('getDossier', () => {
    it('returns null for unknown entity', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);
      expect(ctx.getDossier('view:nonexistent')).toBeNull();
      db.close();
    });

    it('returns dossier for known entity', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      // Insert file
      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/views/orders.js', 'abc', 'js', 20, new Date().toISOString());

      // Insert entity
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'orders', 1, 10, 50, '{"events":["init","destroy"]}');

      const dossier = ctx.getDossier('view:orders');
      expect(dossier).not.toBeNull();
      expect(dossier!.entityName).toBe('orders');
      expect(dossier!.kind).toBe('view');
      expect(dossier!.data?.['events']).toEqual(['init', 'destroy']);
      db.close();
    });
  });

  describe('getWrapperLevel', () => {
    it('returns null for entity with no WX-WRAPPER finding', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/w.js', 'x', 'js', 5, new Date().toISOString());
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('wrapper', 'sealed', 1, 0, 10, '{}');

      expect(ctx.getWrapperLevel('wrapper:sealed')).toBeNull();
      db.close();
    });

    it('returns L2 level from WX-WRAPPER finding', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/w.js', 'x', 'js', 5, new Date().toISOString());
      const entityId = db
        .prepare(
          `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('wrapper', 'registry', 1, 0, 10, '{}');

      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'WX-WRAPPER:src/w.js:abc123',
        'WX-WRAPPER',
        1,
        0,
        10,
        1, // entity_id
        2,
        'high',
        JSON.stringify({ level: 'L2', blastRadius: ['e:2', 'e:3'], hazards: ['registry-leak'] }),
        'webix.ui(...)',
      );

      const result = ctx.getWrapperLevel('wrapper:registry');
      expect(result).not.toBeNull();
      expect(result!.level).toBe('L2');
      expect(result!.blastRadius).toEqual(['e:2', 'e:3']);
      expect(result!.hazards).toEqual(['registry-leak']);
      db.close();
    });
  });

  describe('getProxyTable', () => {
    it('returns null for unknown proxy', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);
      expect(ctx.getProxyTable('nonexistentProxy')).toBeNull();
      db.close();
    });

    it('returns endpoints from WX-PROXY-DEF findings', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/p.js', 'x', 'js', 5, new Date().toISOString());

      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'proxy:ordersProxy:load',
        'WX-PROXY-DEF',
        1,
        0,
        10,
        null,
        0,
        'high',
        JSON.stringify({ operation: 'load', method: 'GET' }),
        'transform_body_load',
      );

      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'proxy:ordersProxy:load:url',
        'WX-PROXY-URL',
        1,
        0,
        10,
        null,
        0,
        'high',
        JSON.stringify({ operation: 'load', url: '/api/orders' }),
        '/api/orders',
      );

      const table = ctx.getProxyTable('ordersProxy');
      expect(table).not.toBeNull();
      expect(table!.proxyName).toBe('ordersProxy');
      expect(table!.endpoints.length).toBeGreaterThan(0);
      const loadEp = table!.endpoints.find((e) => e.operation === 'load');
      expect(loadEp?.url).toBe('/api/orders');
      db.close();
    });
  });

  describe('getBlastRadius', () => {
    it('returns empty array for entity with no relations', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/a.js', 'x', 'js', 1, new Date().toISOString());
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'a', 1, 0, 5, '{}');

      const radius = ctx.getBlastRadius(1, 3);
      expect(radius).toEqual([]);
      db.close();
    });

    it('returns transitive closure at depth 2', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/x.js', 'x', 'js', 1, new Date().toISOString());

      // e1: view/a  e2: view/b (references a)  e3: view/c (references b)
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'a', 1, 0, 5, '{}');
      const e2 = db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'b', 1, 10, 15, '{}');
      const e3 = db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'c', 1, 20, 25, '{}');

      // b references a
      db.prepare(
        `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(2, 1, 'references', 1, 10, 15, '{}');

      // c references b
      db.prepare(
        `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(3, 2, 'references', 1, 20, 25, '{}');

      // depth=1 from e1: should find e2 (who references e1)
      const r1 = ctx.getBlastRadius(1, 1);
      expect(r1).toContain('2');

      // depth=2 from e1: should find e2 and e3
      const r2 = ctx.getBlastRadius(1, 2);
      expect(r2).toContain('2');
      expect(r2).toContain('3');
      db.close();
    });
  });

  describe('getFindingsForFile', () => {
    it('returns empty array for unknown file', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);
      expect(ctx.getFindingsForFile('no/such/file.js')).toEqual([]);
      db.close();
    });

    it('returns findings for a file', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/a.js', 'x', 'js', 1, new Date().toISOString());
      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('WX-IMPORT:src/a.js:1', 'WX-IMPORT', 1, 0, 10, null, 0, 'high', '{}', 'import webix');
      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('WX-VIEW:src/a.js:2', 'WX-VIEW', 1, 10, 20, null, 0, 'medium', '{}', 'webix.ui');

      const all = ctx.getFindingsForFile('src/a.js');
      expect(all.length).toBe(2);

      const byRule = ctx.getFindingsForFile('src/a.js', 'WX-IMPORT');
      expect(byRule.length).toBe(1);
      expect(byRule[0].rule).toBe('WX-IMPORT');
      db.close();
    });
  });

  describe('getFindingsForRule', () => {
    it('returns findings filtered by rule', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/a.js', 'x', 'js', 1, new Date().toISOString());
      db.prepare(
        `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('WX-IMPORT:src/a.js:1', 'WX-IMPORT', 1, 0, 10, null, 0, 'high', '{}', 'import');

      const results = ctx.getFindingsForRule('WX-IMPORT');
      expect(results.length).toBe(1);
      expect(results[0].rule).toBe('WX-IMPORT');
      db.close();
    });
  });

  describe('getEntitiesForFile', () => {
    it('returns empty array for unknown file', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);
      expect(ctx.getEntitiesForFile('no/such/file.js')).toEqual([]);
      db.close();
    });

    it('returns entity IDs for a file', () => {
      const db = openTestDb();
      const ctx = new CodemodContext(db, tmpDir);

      db.prepare(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run('src/a.js', 'x', 'js', 1, new Date().toISOString());
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('view', 'a', 1, 0, 5, '{}');
      db.prepare(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('widget_id', 'btn1', 1, 10, 15, '{}');

      const ids = ctx.getEntitiesForFile('src/a.js');
      expect(ids.length).toBe(2);
      db.close();
    });
  });
});
