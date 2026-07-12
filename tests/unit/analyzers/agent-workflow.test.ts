import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, initSqlJsSync } from '../../../src/index/sqlite-adapter.js';
import type { Database } from '../../../src/index/sqlite-adapter.js';
import { applySchema, insertEntity, insertFile, insertFinding } from '../../helpers/schema-mirror.js';
import { buildAgentBrief, listInventory, loadPlanNodes } from '../../../src/analyzers/agent-workflow.js';

beforeAll(async () => { await initSqlJsSync(); });

describe('agent workflow index queries', () => {
  let db: Database;

  beforeEach(() => {
    db = createTestDb();
    applySchema(db);
  });

  afterEach(() => db.close());

  it('lists entities with the file path and aggregate risk an agent needs to select a target', () => {
    const fileId = insertFile(db, 'src/orders-grid.jsx');
    const entityId = insertEntity(db, 'view', 'ordersGrid', fileId);
    insertFinding(db, 'finding-high', 'WX-VIEW', fileId, {}, '', entityId, 4);

    expect(listInventory(db)).toEqual([
      expect.objectContaining({
        id: entityId,
        kind: 'view',
        name: 'ordersGrid',
        file: 'src/orders-grid.jsx',
        findingCount: 1,
        maxRisk: 4,
      }),
    ]);
  });

  it('builds a concise brief with prioritized migration targets and an executable next command', () => {
    const highFileId = insertFile(db, 'src/orders-grid.jsx');
    const lowFileId = insertFile(db, 'src/toolbar.jsx');
    const highEntityId = insertEntity(db, 'view', 'ordersGrid', highFileId);
    const lowEntityId = insertEntity(db, 'view', 'toolbar', lowFileId);
    insertFinding(db, 'finding-high', 'WX-VIEW', highFileId, {}, '', highEntityId, 5);
    insertFinding(db, 'finding-low', 'WX-VIEW', lowFileId, {}, '', lowEntityId, 1);

    expect(buildAgentBrief(db)).toMatchObject({
      summary: { files: 2, entities: 2, findings: 2 },
      priorityTargets: [
        expect.objectContaining({ id: highEntityId, name: 'ordersGrid', maxRisk: 5 }),
        expect.objectContaining({ id: lowEntityId, name: 'toolbar', maxRisk: 1 }),
      ],
      nextCommands: [
        `dewebix analyze component ${highEntityId}`,
        'dewebix analyze blast-radius ' + highEntityId,
        'dewebix plan --waves',
      ],
    });
  });

  it('derives plan dependencies from indexed references instead of returning an empty plan', () => {
    const fileId = insertFile(db, 'src/orders-grid.jsx');
    const gridId = insertEntity(db, 'view', 'ordersGrid', fileId);
    const dataId = insertEntity(db, 'collection', 'ordersData', fileId);
    db.prepare(
      `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
       VALUES (?, ?, 'references', ?, 0, 1, '{}')`,
    ).run(gridId, dataId, fileId);

    expect(loadPlanNodes(db)).toEqual([
      { id: String(gridId), deps: [String(dataId)], kind: 'view' },
      { id: String(dataId), deps: [], kind: 'collection' },
    ]);
  });
});
