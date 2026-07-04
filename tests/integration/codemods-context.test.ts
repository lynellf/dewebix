/**
 * Integration tests for CodemodContext wiring in codemods
 * Per m4-unblock/phase-4-codemod-context.md
 *
 * These tests verify that codemods produce richer output when a CodemodContext
 * is provided vs. the original behaviour when absent (back-compat).
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore, initStore } from '../../src/index/store.js';
import type { Database } from '../../src/index/sqlite-adapter.js';
import { CodemodContext } from '../../src/codemods/context.js';
import { scaffoldCodemod } from '../../src/codemods/scaffold.js';
import { refactorWrapper } from '../../src/codemods/wrapper.js';
import { generateProxyModule } from '../../src/codemods/proxy.js';

let tmpDir: string;
let db: Database;
let ctx: CodemodContext;

beforeAll(async () => { await initStore(); });

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'dewebix-ctx-it-'));
  db = openStore(join(tmpDir, 'index.db'));

  // Seed minimal schema.
  db.prepare(
    `INSERT INTO files (path, hash, lang, loc, scanned_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run('src/orders.js', 'abc', 'js', 50, new Date().toISOString());

  db.prepare(
    `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run('view', 'orders', 1, 0, 100, JSON.stringify({ events: ['init', 'dataConfig'] }));

  db.prepare(
    `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'WX-WRAPPER:src/orders.js:abc',
    'WX-WRAPPER',
    1,
    0,
    100,
    null,
    1,
    'high',
    JSON.stringify({ level: 'L1', blastRadius: [], hazards: [] }),
    'webix.ui',
  );

  db.prepare(
    `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'WX-VIEW:src/orders.js:abc',
    'WX-VIEW',
    1,
    10,
    30,
    null,
    0,
    'medium',
    '{}',
    'view config',
  );

  ctx = new CodemodContext(db, tmpDir, false);
});

afterEach(() => {
  db.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('scaffoldCodemod with context', () => {
  it('produces richer MIGRATION.md when context is provided', async () => {
    const changesNoCtx = await scaffoldCodemod({ entityId: 'view:orders' });
    const migrationNoCtx = changesNoCtx.find((c) => c.path?.endsWith('.MIGRATION.md'));

    const changesWithCtx = await scaffoldCodemod(
      { entityId: 'view:orders', ctx },
      ctx,
    );
    const migrationWithCtx = changesWithCtx.find((c) => c.path?.endsWith('.MIGRATION.md'));

    // Without ctx: no dossier info
    expect(migrationNoCtx?.diff).not.toContain('Kind:');
    expect(migrationNoCtx?.diff).not.toContain('events');

    // With ctx: dossier events are included
    expect(migrationWithCtx?.diff).toContain('Kind:');
    expect(migrationWithCtx?.diff).toContain('view');
    expect(migrationWithCtx?.diff).toContain('events');
    expect(migrationWithCtx?.diff).toContain('init');
  });

  it('back-compat: scaffold without ctx produces original output', async () => {
    const changesNoCtx = await scaffoldCodemod({ entityId: 'view:orders' });
    const changesWithCtx = await scaffoldCodemod(
      { entityId: 'view:orders' },
      undefined, // no ctx
    );
    // Both should produce 4 files
    expect(changesNoCtx.length).toBe(4);
    expect(changesWithCtx.length).toBe(4);
  });
});

describe('refactorWrapper with context', () => {
  it('derives level from context when level is unknown', () => {
    // Without ctx, unknown level stays unknown → no refusal.
    const noCtx = refactorWrapper({ entityId: 'view:orders', level: 'unknown' });
    expect(noCtx.refused).toBe(false);

    // With ctx, derives L1 from WX-WRAPPER finding → no refusal (L1 is allowed).
    const withCtx = refactorWrapper(
      { entityId: 'view:orders', level: 'unknown', ctx },
    );
    expect(withCtx.refused).toBe(false);
  });

  it('refuses L2/L3 derived from context without --force', () => {
    // Insert a wrapper entity (returns the new ID).
    const wrapperRow = db
      .prepare<[string, string, number, number, number, string], { id: number }>(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get('wrapper', 'orders', 1, 0, 100, '{}') as { id: number } | undefined;
    const wrapperEntityId = wrapperRow?.id ?? 0;

    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'WX-WRAPPER:src/orders.js:L2',
      'WX-WRAPPER',
      1,
      0,
      100,
      wrapperEntityId,
      2,
      'high',
      JSON.stringify({ level: 'L2', blastRadius: ['e:2'], hazards: ['registry-leak'] }),
      'webix.ui',
    );

    // getWrapperLevel looks for kind=wrapper and name=orders.
    const withCtx = refactorWrapper(
      { entityId: 'wrapper:orders', level: 'unknown', ctx },
    );
    expect(withCtx.refused).toBe(true);
    expect(withCtx.reason).toContain('L2');
  });

  it('allows L2 with force and prints blast-radius', () => {
    const wrapperRow = db
      .prepare<[string, string, number, number, number, string], { id: number }>(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get('wrapper', 'orders2', 1, 0, 100, '{}') as { id: number } | undefined;
    const wrapperEntityId = wrapperRow?.id ?? 0;

    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'WX-WRAPPER:src/orders.js:L2:v2',
      'WX-WRAPPER',
      1,
      0,
      100,
      wrapperEntityId,
      2,
      'high',
      JSON.stringify({ level: 'L2', blastRadius: ['e:2', 'e:3'], hazards: ['registry-leak'] }),
      'webix.ui',
    );

    const result = refactorWrapper(
      { entityId: 'wrapper:orders2', level: 'unknown', force: true, ctx },
    );
    expect(result.refused).toBe(false);
  });
});

describe('generateProxyModule with context', () => {
  it('derives endpoints from context when not provided', () => {
    db.prepare(
      `INSERT INTO files (path, hash, lang, loc, scanned_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('src/proxy.js', 'xyz', 'js', 10, new Date().toISOString());

    db.prepare(
      `INSERT INTO findings (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'proxy:ordersProxy:load',
      'WX-PROXY-DEF',
      2,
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
      2,
      0,
      10,
      null,
      0,
      'high',
      JSON.stringify({ operation: 'load', url: '/api/orders' }),
      '/api/orders',
    );

    // Without ctx and no endpoints: produces stub
    const noCtxStub = generateProxyModule(
      { name: 'ordersProxy', entityId: 'proxy:ordersProxy', endpoints: [] },
      undefined,
    );
    expect(noCtxStub.length).toBeGreaterThan(0);
    expect(noCtxStub[0].diff ?? '').toContain('TODO');

    // With ctx: derives endpoints from context
    const withCtx = generateProxyModule(
      { name: 'ordersProxy', entityId: 'proxy:ordersProxy', endpoints: [], ctx },
      ctx,
    );
    const content = withCtx[0].diff ?? '';
    expect(content).toContain('/api/orders');
    expect(content).toContain('load');
  });
});
